import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { App } from "supertest/types.js";
import { AppModule } from "./../src/app.module.js";
import { configureApp } from "./../src/app.setup.js";
import { run } from "./../src/db/delete-organization.js";
import { FlagsService } from "./../src/flags/flags.service.js";
import type { PrismaClient } from "./../src/generated/prisma/client.js";
import { as, signIn } from "./auth.js";
import { appPrisma, resetDatabase, testPrisma } from "./db.js";

// Deleting a suite organization (dbqm45/pdi docs/plan-usuwanie-organizacji.md, step 3), as the operator's command does
// it: under row-level security as the app's role. Two organizations hold the same keys; only "globex" goes, with its
// sessions, and a person in both keeps their session in the other, without globex among those to switch to.
describe("deleting an organization (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let db: PrismaClient;
  let flags: FlagsService;
  const env = { OIDC_ORGANIZATION: "default" };
  const call = async (args: string[], environment: NodeJS.ProcessEnv = env) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await run(args, { db, env: environment, out: (l) => out.push(l), err: (l) => err.push(l) });
    return { code, out: out.map((l) => JSON.parse(l) as Record<string, unknown>), err: err.join("\n") };
  };

  beforeAll(async () => {
    prisma = testPrisma();
    db = appPrisma();
    await resetDatabase(prisma);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    flags = moduleRef.get(FlagsService);
    for (const organization of ["globex", "default"]) {
      const { service } = await flags.registerService(organization, { key: "orders-api", name: "Orders" }, "a.lee");
      await flags.createFlag(organization, { key: "new-checkout", description: "x", type: "release", serviceIds: [service.id], tags: [] }, "a.lee");
      await flags.setEnvironment(organization, "new-checkout", "test", true, "a.lee");
      await flags.setRuleSettings(organization, { staleThresholdDays: 7 }, "a.lee");
      await flags.recordCheckIn(organization, service.id, "test");
    }
    await prisma.notificationSettings.create({ data: { organization: "globex", enabled: true, webhookUrl: "https://hooks.example.com/globex" } });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
    await prisma.$disconnect();
  });

  it("ORG-DEL-E2E-01: refuses the default organization, a wrong confirmation and bad arguments; a dry run deletes nothing", async () => {
    for (const [args, environment, message] of [
      [["default", "--dry-run"], env, /default organization/],
      [["acme", "--dry-run"], { OIDC_ORGANIZATION: "acme" }, /default organization/],
      [["globex", "--dry-run"], {}, /OIDC_ORGANIZATION is not set/],
      [["globex", "--confirm", "globe"], env, /--confirm must repeat the alias/],
      [["globex"], env, /usage/],
      [["globex", "--dry-run", "--confirm", "globex"], env, /usage/],
      [["Globex", "--dry-run"], env, /lowercase/],
    ] as const) {
      const result = await call([...args], environment);
      expect([result.code, result.err]).toEqual([2, expect.stringMatching(message)]);
    }

    const globexAdmin = await signIn(prisma, "admin", "g.admin", { organization: "globex", organizations: [{ organization: "globex", role: "admin" }] });
    await signIn(prisma, "editor", "both", {
      organization: "default",
      organizations: [
        { organization: "default", role: "editor" },
        { organization: "globex", role: "admin" },
      ],
    });
    expect(await as(app, globexAdmin).get("/api/flags").expect(200)).toBeTruthy();
    const dry = await call(["globex", "--dry-run"]);
    expect(dry.code).toBe(0);
    expect(dry.out).toEqual([
      {
        organization: "globex",
        dryRun: true,
        flags: 1,
        services: 1,
        bindings: 1,
        auditEntries: expect.any(Number),
        settings: 2,
        sessions: 1,
        sessionsNarrowed: 1,
      },
    ]);
    expect(dry.out[0].auditEntries).toBeGreaterThan(0);
    expect(await prisma.flag.count({ where: { organization: "globex" } })).toBe(1);
  });

  it("ORG-DEL-E2E-02: deletes every row and session of the organization; the other stays; a second run finds nothing", async () => {
    const before = {
      flags: await prisma.flag.count({ where: { organization: "default" } }),
      audit: await prisma.auditLogEntry.count({ where: { organization: "default" } }),
      environments: await prisma.flagEnvironment.count(),
    };
    const done = await call(["globex", "--confirm", "globex"]);
    expect([done.code, done.out[0].dryRun, done.out[0].flags, done.out[0].sessions]).toEqual([0, false, 1, 1]);

    for (const table of ["flag", "service", "flagServiceBinding", "auditLogEntry", "notificationSettings", "ruleSettings", "session"] as const) {
      expect([table, await (prisma[table] as unknown as { count: (a: object) => Promise<number> }).count({ where: { organization: "globex" } })]).toEqual([
        table,
        0,
      ]);
    }
    expect(await prisma.flagEnvironment.count()).toBe(before.environments / 2);
    expect(await prisma.serviceCheckIn.count()).toBe(1);
    expect(await prisma.flag.count({ where: { organization: "default" } })).toBe(before.flags);
    expect(await prisma.auditLogEntry.count({ where: { organization: "default" } })).toBe(before.audit);
    expect(await prisma.ruleSettings.count({ where: { organization: "default" } })).toBe(1);

    const both = await prisma.session.findFirstOrThrow({ where: { username: "both" } });
    expect(both.organizations).toEqual([{ organization: "default", role: "editor" }]);
    const viewer = as(app, await signIn(prisma, "viewer", "v", { organization: "default", organizations: [{ organization: "default", role: "viewer" }] }));
    const listed = (await viewer.get("/api/flags").expect(200)).body as Array<{ key: string }>;
    expect(listed.map((f) => f.key)).toEqual(["new-checkout"]);

    const again = await call(["globex", "--confirm", "globex"]);
    expect(again.code).toBe(0);
    expect(again.out[0]).toEqual({
      organization: "globex",
      dryRun: false,
      flags: 0,
      services: 0,
      bindings: 0,
      auditEntries: 0,
      settings: 0,
      sessions: 0,
      sessionsNarrowed: 0,
    });
    expect(again.err).toMatch(/nothing of globex was left/);
  });
});
