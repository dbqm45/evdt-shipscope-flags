import { Test } from "@nestjs/testing";
import { appPrisma, resetDatabase, testPrisma } from "../test/db.js";
import { loadState, seedState } from "./db/load-state.js";
import { FlagsService, rowId } from "./flags/flags.service.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { acrossOrganizations, assignUnownedRows, defaultOrganization, enterOrganization, scoped, UNOWNED } from "./organization.js";
import { hashToken } from "./flags/sdk-auth.js";
import { PrismaModule } from "./prisma/prisma.service.js";

/** The organization of the server under test (no OIDC_ORGANIZATION). */
const ORG = "default";
const T0 = new Date("2026-10-01T08:00:00.000Z");

describe("defaultOrganization", () => {
  it("OR-01: is OIDC_ORGANIZATION, else default", () => {
    expect(defaultOrganization({ OIDC_ORGANIZATION: " di " })).toBe("di");
    expect(defaultOrganization({ OIDC_ORGANIZATION: " " })).toBe("default");
    expect(defaultOrganization({})).toBe("default");
  });
});

describe("rowId", () => {
  it("OR-07: keeps the default organization's ids and names any other organization in its own", () => {
    expect(rowId("flag", "default", "new-checkout")).toBe("flag-new-checkout");
    expect(rowId("svc", "globex", "orders-api")).toBe("svc-orders-api~globex");
  });
});

describe("organizations in the database (PostgreSQL)", () => {
  /** Fixtures, past row-level security. */
  let prisma: PrismaClient;
  /** As the API connects: under row-level security. */
  let app: PrismaClient;
  let flags: FlagsService;

  beforeAll(async () => {
    prisma = testPrisma();
    app = appPrisma();
    const moduleRef = await Test.createTestingModule({ imports: [PrismaModule], providers: [FlagsService] }).compile();
    flags = moduleRef.get(FlagsService);
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.$disconnect();
  });

  const service = (id: string, organization: string, key = "orders-api") =>
    prisma.service.create({ data: { id, organization, key, name: key, registeredAt: T0, registeredBy: "seed", credentialLastRotated: T0 } });
  const flag = (id: string, organization: string, key = "new-checkout") =>
    prisma.flag.create({ data: { id, organization, key, description: key, type: "release", createdAt: T0, createdBy: "seed", tags: [] } });

  it("OR-02: the same flag and service key in two organizations", async () => {
    await service("svc-a", "default");
    await service("svc-b", "globex");
    await flag("flag-a", "default");
    await flag("flag-b", "globex");
    await expect(service("svc-c", "globex")).rejects.toThrow(/Unique constraint/);
    await expect(flag("flag-c", "globex")).rejects.toThrow(/Unique constraint/);
  });

  it("OR-03: a binding never joins a flag and a service of two organizations", async () => {
    await service("svc-a", "default");
    await service("svc-b", "globex");
    await flag("flag-a", "default");
    const bind = (serviceId: string) =>
      prisma.flagServiceBinding.create({ data: { flagId: "flag-a", serviceId, organization: "default", position: 0, readMode: "runtime" } });

    await expect(bind("svc-b")).rejects.toThrow(/Foreign key constraint/);
    await expect(
      prisma.flagServiceBinding.create({ data: { flagId: "flag-a", serviceId: "svc-b", organization: "globex", position: 0, readMode: "runtime" } }),
    ).rejects.toThrow(/Foreign key constraint/);
    await bind("svc-a");
    expect(await prisma.flagServiceBinding.count()).toBe(1);
  });

  it("OR-04: the service reads and writes only its organization", async () => {
    await service("svc-g", "globex");
    await flag("flag-g", "globex");
    await prisma.auditLogEntry.create({
      data: { id: "g1", organization: "globex", timestamp: T0, actor: "a.lee", action: "flag-created", flagKey: "new-checkout" },
    });
    await prisma.ruleSettings.create({ data: { organization: "globex", staleThresholdDays: 7 } });

    expect(await flags.listFlags(ORG)).toEqual([]);
    expect(await flags.listServices(ORG)).toEqual([]);
    expect((await flags.listAuditLog(ORG)).entries).toEqual([]);
    expect(await flags.evaluate(ORG, "prod")).toEqual({});
    await expect(flags.evaluate(ORG, "prod", "orders-api")).rejects.toThrow(/Unknown service/);
    await expect(flags.setEnvironment(ORG, "new-checkout", "test", true, "m.chen")).rejects.toThrow(/not found/);
    expect((await flags.getRuleSettings(ORG)).staleThresholdDays).not.toBe(7);

    // The same keys again, in this server's organization.
    const { service: registered } = await flags.registerService(ORG, { key: "orders-api", name: "Orders API" }, "m.chen");
    const created = await flags.createFlag(ORG, { key: "new-checkout", description: "d", type: "release", serviceIds: [registered.id], tags: [] }, "m.chen");
    expect(created.services).toEqual([{ serviceId: registered.id, readMode: "runtime" }]);
    expect(await prisma.flag.count({ where: { organization: "default" } })).toBe(1);
    expect(await prisma.flagServiceBinding.findMany({ select: { organization: true } })).toEqual([{ organization: "default" }]);
    expect(await prisma.auditLogEntry.count({ where: { organization: "globex" } })).toBe(1);
  });

  it("OR-05: unowned rows go to the default organization once, with the binding's keys", async () => {
    expect(await loadState(app, seedState(), UNOWNED)).toBe(true);
    await prisma.notificationSettings.create({ data: { organization: UNOWNED, enabled: false, webhookUrl: "" } });
    await prisma.ruleSettings.create({ data: { organization: UNOWNED, staleThresholdDays: 45 } });
    expect(await flags.listFlags(ORG)).toEqual([]);

    const assigned = await assignUnownedRows(app, "default");

    const seed = seedState();
    const bindings = seed.flags.reduce((sum, f) => sum + f.services.length, 0);
    expect(assigned).toEqual({ services: seed.services.length, flags: seed.flags.length, bindings, auditEntries: seed.auditLog.length, settings: 2 });
    expect(await flags.listFlags(ORG)).toHaveLength(seed.flags.length);
    expect((await flags.getRuleSettings(ORG)).staleThresholdDays).toBe(45);
    expect(await assignUnownedRows(app, "default")).toEqual({ services: 0, flags: 0, bindings: 0, auditEntries: 0, settings: 0 });
  });

  it("OR-06: an unowned settings row does not replace the organization's own", async () => {
    await prisma.ruleSettings.create({ data: { organization: "default", staleThresholdDays: 14 } });
    await prisma.ruleSettings.create({ data: { organization: UNOWNED, staleThresholdDays: 45 } });

    expect((await assignUnownedRows(app, "default")).settings).toBe(0);
    expect(await prisma.ruleSettings.findMany()).toEqual([{ organization: "default", staleThresholdDays: 14 }]);
    await expect(assignUnownedRows(app, UNOWNED)).rejects.toThrow(/cannot be empty/);
  });

  it("OR-08: row-level security shows the API only the organization its transaction names", async () => {
    await service("svc-a", "default");
    await service("svc-b", "globex", "billing-api");
    await flag("flag-a", "default");
    await prisma.flagEnvironment.create({ data: { flagId: "flag-a", environment: "test", enabled: true, updatedAt: T0, updatedBy: "seed" } });
    await prisma.ruleSettings.create({ data: { organization: "globex", staleThresholdDays: 7 } });

    // No organization named: nothing, not even after a scoped transaction left '' behind on the connection.
    expect(await app.service.count()).toBe(0);
    await scoped(app, "default", async () => undefined);
    expect(await app.service.count()).toBe(0);
    expect(await app.flagEnvironment.count()).toBe(0);

    expect(await scoped(app, "default", (tx) => tx.service.findMany({ select: { key: true } }))).toEqual([{ key: "orders-api" }]);
    expect(await scoped(app, "globex", (tx) => tx.service.findMany({ select: { key: true } }))).toEqual([{ key: "billing-api" }]);
    expect(await scoped(app, "globex", (tx) => tx.flagEnvironment.count())).toBe(0);
    expect(await scoped(app, "default", (tx) => tx.ruleSettings.count())).toBe(0);

    // A query that forgets its organization's filter still cannot touch another organization's rows.
    expect(await scoped(app, "default", (tx) => tx.service.updateMany({ data: { name: "taken" } }))).toEqual({ count: 1 });
    expect(await prisma.service.findUniqueOrThrow({ where: { id: "svc-b" } })).toMatchObject({ name: "billing-api" });
    await expect(
      scoped(app, "default", (tx) =>
        tx.flag.create({
          data: { id: "flag-x", organization: "globex", key: "x", description: "x", type: "release", createdAt: T0, createdBy: "a", tags: [] },
        }),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(scoped(app, "", async () => 1)).rejects.toThrow(/needs an organization/);
  });

  it("OR-09: reading across organizations sees the services of all, writes none of them", async () => {
    await service("svc-a", "default");
    await service("svc-b", "globex", "billing-api");

    expect(await acrossOrganizations(app, (tx) => tx.service.count())).toBe(2);
    expect(await acrossOrganizations(app, (tx) => tx.service.updateMany({ data: { name: "taken" } }))).toEqual({ count: 0 });
    expect(await acrossOrganizations(app, (tx) => tx.ruleSettings.count())).toBe(0);
    // Entering one organization ends the view across them.
    expect(
      await acrossOrganizations(app, async (tx) => {
        await enterOrganization(tx, "globex");
        return tx.service.findMany({ select: { key: true } });
      }),
    ).toEqual([{ key: "billing-api" }]);
  });

  it("OR-10: the service works in the organization it is given, and the same key in another gets its own id", async () => {
    const { service: ours } = await flags.registerService(ORG, { key: "orders-api", name: "Orders API" }, "m.chen");
    const { service: theirs, token } = await flags.registerService("globex", { key: "orders-api", name: "Orders API" }, "a.lee");
    expect([ours.id, theirs.id]).toEqual(["svc-orders-api", "svc-orders-api~globex"]);
    await flags.createFlag("globex", { key: "new-checkout", description: "d", type: "release", serviceIds: [theirs.id], tags: [] }, "a.lee");
    await flags.setEnvironment("globex", "new-checkout", "test", true, "a.lee");

    expect(await flags.listFlags(ORG)).toEqual([]);
    expect((await flags.listFlags("globex")).map((f) => f.id)).toEqual(["flag-new-checkout~globex"]);
    expect(await flags.serviceByToken(hashToken(token))).toEqual({ id: theirs.id, key: "orders-api", organization: "globex" });
    expect(await flags.evaluate("globex", "test", "orders-api")).toEqual({ "new-checkout": true });
    expect(await flags.evaluate(ORG, "test", "orders-api")).toEqual({});
    // A service id of another organization is unknown here.
    await expect(flags.createFlag(ORG, { key: "f", description: "d", type: "release", serviceIds: [theirs.id], tags: [] }, "m.chen")).rejects.toThrow(
      /Unknown service id/,
    );
    await expect(flags.rotateCredential(ORG, theirs.id, false, "m.chen")).rejects.toThrow(/not found/);
    await flags.recordCheckIn("globex", theirs.id, "prod");
    await flags.recordCheckIn(ORG, theirs.id, "qa");
    expect(await prisma.serviceCheckIn.findMany({ select: { environment: true } })).toEqual([{ environment: "prod" }]);
    expect((await flags.listAuditLog(ORG)).entries.map((e) => e.action)).toEqual(["service-registered"]);
  });

  it("OR-11: NOTIFY_WEBHOOK_URL is the default organization's webhook only", async () => {
    vi.stubEnv("NOTIFY_WEBHOOK_URL", "https://hooks.example.com/services/T0/B0/secret");
    try {
      expect((await flags.getNotifications(ORG)).webhookUrl).not.toBe("");
      expect((await flags.getNotifications("globex")).webhookUrl).toBe("");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
