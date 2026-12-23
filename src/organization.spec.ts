import { Test } from "@nestjs/testing";
import { resetDatabase, testPrisma } from "../test/db.js";
import { loadState, seedState } from "./db/load-state.js";
import { FlagsService } from "./flags/flags.service.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { assignUnownedRows, defaultOrganization, UNOWNED } from "./organization.js";
import { PrismaModule } from "./prisma/prisma.service.js";

const T0 = new Date("2026-10-01T08:00:00.000Z");

describe("defaultOrganization", () => {
  it("OR-01: is OIDC_ORGANIZATION, else default", () => {
    expect(defaultOrganization({ OIDC_ORGANIZATION: " di " })).toBe("di");
    expect(defaultOrganization({ OIDC_ORGANIZATION: " " })).toBe("default");
    expect(defaultOrganization({})).toBe("default");
  });
});

describe("organizations in the database (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let flags: FlagsService;

  beforeAll(async () => {
    prisma = testPrisma();
    const moduleRef = await Test.createTestingModule({ imports: [PrismaModule], providers: [FlagsService] }).compile();
    flags = moduleRef.get(FlagsService);
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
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

    expect(await flags.listFlags()).toEqual([]);
    expect(await flags.listServices()).toEqual([]);
    expect((await flags.listAuditLog()).entries).toEqual([]);
    expect(await flags.evaluate("prod")).toEqual({});
    await expect(flags.evaluate("prod", "orders-api")).rejects.toThrow(/Unknown service/);
    await expect(flags.setEnvironment("new-checkout", "test", true, "m.chen")).rejects.toThrow(/not found/);
    expect((await flags.getRuleSettings()).staleThresholdDays).not.toBe(7);

    // The same keys again, in this server's organization.
    const { service: registered } = await flags.registerService({ key: "orders-api", name: "Orders API" }, "m.chen");
    const created = await flags.createFlag({ key: "new-checkout", description: "d", type: "release", serviceIds: [registered.id], tags: [] }, "m.chen");
    expect(created.services).toEqual([{ serviceId: registered.id, readMode: "runtime" }]);
    expect(await prisma.flag.count({ where: { organization: "default" } })).toBe(1);
    expect(await prisma.flagServiceBinding.findMany({ select: { organization: true } })).toEqual([{ organization: "default" }]);
    expect(await prisma.auditLogEntry.count({ where: { organization: "globex" } })).toBe(1);
  });

  it("OR-05: unowned rows go to the default organization once, with the binding's keys", async () => {
    expect(await loadState(prisma, seedState(), UNOWNED)).toBe(true);
    await prisma.notificationSettings.create({ data: { organization: UNOWNED, enabled: false, webhookUrl: "" } });
    await prisma.ruleSettings.create({ data: { organization: UNOWNED, staleThresholdDays: 45 } });
    expect(await flags.listFlags()).toEqual([]);

    const assigned = await assignUnownedRows(prisma, "default");

    const seed = seedState();
    const bindings = seed.flags.reduce((sum, f) => sum + f.services.length, 0);
    expect(assigned).toEqual({ services: seed.services.length, flags: seed.flags.length, bindings, auditEntries: seed.auditLog.length, settings: 2 });
    expect(await flags.listFlags()).toHaveLength(seed.flags.length);
    expect((await flags.getRuleSettings()).staleThresholdDays).toBe(45);
    expect(await assignUnownedRows(prisma, "default")).toEqual({ services: 0, flags: 0, bindings: 0, auditEntries: 0, settings: 0 });
  });

  it("OR-06: an unowned settings row does not replace the organization's own", async () => {
    await prisma.ruleSettings.create({ data: { organization: "default", staleThresholdDays: 14 } });
    await prisma.ruleSettings.create({ data: { organization: UNOWNED, staleThresholdDays: 45 } });

    expect((await assignUnownedRows(prisma, "default")).settings).toBe(0);
    expect(await prisma.ruleSettings.findMany()).toEqual([{ organization: "default", staleThresholdDays: 14 }]);
    await expect(assignUnownedRows(prisma, UNOWNED)).rejects.toThrow(/cannot be empty/);
  });
});
