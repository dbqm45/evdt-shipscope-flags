import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types.js";
import { AppModule } from "./../src/app.module.js";
import { configureApp } from "./../src/app.setup.js";
import { FlagsService } from "./../src/flags/flags.service.js";
import type { PrismaClient } from "./../src/generated/prisma/client.js";
import { as, signIn } from "./auth.js";
import { resetDatabase, testPrisma } from "./db.js";

// Isolation between organizations (docs/plan-wielodostepnosc.md, steps 2 and 3). The API under test runs as a role
// under row-level security (test/app-role.ts). People signed in to the default organization see only its rows;
// another organization, "globex", has the same flag and service keys, a webhook, settings and audit entries, and none
// of it may show. A person in both works in one at a time, with their role there.
describe("organizations (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let flags: FlagsService;
  let globexToken: string;
  let ownToken: string;

  beforeAll(async () => {
    prisma = testPrisma();
    await resetDatabase(prisma);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    flags = moduleRef.get(FlagsService);

    const globex = await flags.registerService("globex", { key: "orders-api", name: "Globex orders" }, "a.lee");
    globexToken = globex.token;
    await flags.createFlag("globex", { key: "new-checkout", description: "Globex", type: "release", serviceIds: [globex.service.id], tags: [] }, "a.lee");
    await flags.createFlag("globex", { key: "globex-only", description: "Globex", type: "feature", serviceIds: [globex.service.id], tags: [] }, "a.lee");
    await flags.setEnvironment("globex", "new-checkout", "test", true, "a.lee");
    await flags.setRuleSettings("globex", { staleThresholdDays: 7 }, "a.lee");
    await prisma.notificationSettings.create({ data: { organization: "globex", enabled: true, webhookUrl: "https://hooks.example.com/globex" } });

    const admin = as(app, await signIn(prisma, "admin"));
    const own = (await admin.post("/api/services").send({ key: "orders-api" }).expect(201)).body as { service: { id: string }; token: string };
    ownToken = own.token;
    await admin
      .post("/api/flags")
      .send({ key: "new-checkout", type: "release", serviceIds: [own.service.id] })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it("ORG-E2E-01: flags, services, the audit log and settings show only the default organization", async () => {
    const viewer = as(app, await signIn(prisma, "admin", "viewer-of-default"));
    const listed = (await viewer.get("/api/flags").expect(200)).body as Array<{ id: string; key: string; environments: { test: { enabled: boolean } } }>;
    expect(listed.map((f) => [f.id, f.key, f.environments.test.enabled])).toEqual([["flag-new-checkout", "new-checkout", false]]);
    const services = (await viewer.get("/api/services").expect(200)).body as Array<{ id: string; name: string }>;
    expect(services.map((s) => [s.id, s.name])).toEqual([["svc-orders-api", "orders-api"]]);
    const audit = (await viewer.get("/api/audit-log").expect(200)).body as { entries: Array<{ actor: string }> };
    expect(audit.entries.length).toBeGreaterThan(0);
    expect(audit.entries.filter((e) => e.actor === "a.lee")).toEqual([]);
    expect((await viewer.get("/api/settings/rules").expect(200)).body).not.toEqual({ staleThresholdDays: 7 });
    expect((await viewer.get("/api/settings/notifications").expect(200)).body).toEqual({ enabled: false, webhookUrl: "" });
  });

  it("ORG-E2E-02: a change by another organization's key or id is a 404", async () => {
    const admin = as(app, await signIn(prisma, "admin"));
    await admin.patch("/api/flags/globex-only/environments/test").send({ enabled: true }).expect(404);
    await admin.patch("/api/flags/globex-only").send({ description: "taken" }).expect(404);
    await admin.delete("/api/flags/globex-only").expect(404);
    await admin.post("/api/services/svc-orders-api~globex/credential").send({}).expect(404);
    await admin.patch("/api/flags/new-checkout/services/svc-orders-api~globex").send({ readMode: "build-time" }).expect(404);
    const untouched = await prisma.flag.findUniqueOrThrow({ where: { id: "flag-globex-only~globex" }, include: { environments: true } });
    expect(untouched.description).toBe("Globex");
    expect(untouched.environments.every((e) => !e.enabled)).toBe(true);
  });

  it("ORG-E2E-03: a service's credential reads its own organization's flags, the shared SDK_TOKEN only the default one's", async () => {
    const server = app.getHttpServer();
    const read = (token: string, query = "env=test") => request(server).get(`/api/v1/sdk/flags?${query}`).set("Authorization", `Bearer ${token}`).expect(200);
    expect((await read(globexToken)).body).toEqual({ env: "test", flags: { "globex-only": false, "new-checkout": true } });
    expect((await read(ownToken)).body).toEqual({ env: "test", flags: { "new-checkout": false } });
    const checkIns = await prisma.serviceCheckIn.findMany({ select: { serviceId: true }, orderBy: { serviceId: "asc" } });
    expect(checkIns.map((c) => c.serviceId)).toEqual(["svc-orders-api", "svc-orders-api~globex"]);

    vi.stubEnv("SDK_TOKEN", "shared-e2e-token");
    try {
      expect((await read("shared-e2e-token")).body).toEqual({ env: "test", flags: { "new-checkout": false } });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("ORG-E2E-04: a person in two organizations works in one at a time, with the role they have there", async () => {
    const organizations = [
      { organization: "default", role: "viewer" as const },
      { organization: "globex", role: "admin" as const },
    ];
    const person = as(app, await signIn(prisma, "viewer", "o.nowak", { organization: "default", organizations }));
    expect((await person.get("/api/me").expect(200)).body).toMatchObject({ role: "viewer", organization: "default", organizations });
    const keys = async () => ((await person.get("/api/flags").expect(200)).body as Array<{ key: string }>).map((f) => f.key);
    expect(await keys()).toEqual(["new-checkout"]);
    // A viewer here: no change.
    await person.patch("/api/flags/new-checkout/environments/test").send({ enabled: true }).expect(403);

    await person.post("/api/session/organization").send({ organization: "globex" }).expect(200);
    expect(await keys()).toEqual(["globex-only", "new-checkout"]);
    expect((await person.get("/api/settings/rules").expect(200)).body).toEqual({ staleThresholdDays: 7 });
    // An admin in globex: the change lands in globex, under the person's name.
    await person.patch("/api/flags/globex-only/environments/test").send({ enabled: true }).expect(200);
    const changed = await prisma.flag.findUniqueOrThrow({ where: { id: "flag-globex-only~globex" }, include: { environments: true } });
    expect(changed.environments.find((e) => e.environment === "test")?.enabled).toBe(true);
    const audit = (await person.get("/api/audit-log?flagKey=globex-only").expect(200)).body as { entries: Array<{ actor: string }> };
    expect(audit.entries[0]?.actor).toBe("o.nowak");

    await person.post("/api/session/organization").send({ organization: "default" }).expect(200);
    expect(await keys()).toEqual(["new-checkout"]);
    await person.patch("/api/flags/new-checkout/environments/test").send({ enabled: true }).expect(403);
  });

  it("ORG-E2E-05: a switch only to one of the person's own organizations, with the CSRF header and a plain body", async () => {
    const person = as(app, await signIn(prisma, "admin", "d.only", { organization: "default", organizations: [{ organization: "default", role: "admin" }] }));
    await person.post("/api/session/organization").send({ organization: "globex" }).expect(403);
    await person.post("/api/session/organization").send({ organization: "globex", role: "admin" }).expect(400);
    await person.post("/api/session/organization").send({}).expect(400);
    const cookie = await signIn(prisma, "admin", "d.csrf", { organization: "default", organizations: [{ organization: "default", role: "admin" }] });
    await request(app.getHttpServer()).post("/api/session/organization").set("Cookie", cookie).send({ organization: "default" }).expect(403);
    // A session older than organizations works in the default one and cannot leave it.
    const older = as(app, await signIn(prisma, "editor", "d.older"));
    expect((await older.get("/api/me").expect(200)).body).toMatchObject({
      role: "editor",
      organization: "default",
      organizations: [{ organization: "default", role: "editor" }],
    });
    await older.post("/api/session/organization").send({ organization: "globex" }).expect(403);
    expect(((await older.get("/api/flags").expect(200)).body as Array<{ key: string }>).map((f) => f.key)).toEqual(["new-checkout"]);
  });
});
