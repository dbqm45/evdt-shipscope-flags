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

// Isolation between organizations (docs/plan-wielodostepnosc.md, step 2). The API under test runs as a role under
// row-level security (test/app-role.ts). Its signed-in people work in the default organization; another organization,
// "globex", has the same flag and service keys, a webhook, settings and audit entries, and none of it may show.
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
});
