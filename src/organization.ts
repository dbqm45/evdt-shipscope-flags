import { Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import type { Prisma, PrismaClient } from "./generated/prisma/client.js";
import { PrismaService } from "./prisma/prisma.service.js";

// Organizations (docs/plan-wielodostepnosc.md). Every flag, service, binding, audit entry and settings row belongs to
// one suite organization, named by its alias. The default organization owns the data written before organizations
// existed, the shared SDK_TOKEN, NOTIFY_WEBHOOK_URL and the demo data.

/** The organization of a server whose identity provider has none (a plain OIDC provider, local runs, tests). */
export const NO_SUITE_ORGANIZATION = "default";

/** Marks rows written before organizations, or by `db:seed`/`db:import`, until assignUnownedRows gives them an owner. */
export const UNOWNED = "";

/** The default organization: OIDC_ORGANIZATION (the suite's SUITE_ORGANIZATION on its server), else "default". */
export function defaultOrganization(env: NodeJS.ProcessEnv = process.env): string {
  return env.OIDC_ORGANIZATION?.trim() || NO_SUITE_ORGANIZATION;
}

type Db = Pick<PrismaClient, "$transaction">;
type Tx = Prisma.TransactionClient;

/**
 * What PostgreSQL's row-level security lets the transaction see (prisma/migrations/*_organization_rls): one
 * organization's rows, rows without an organization (only to write or claim them), or every organization's rows of the
 * few tables read across them, never written.
 */
interface Scope {
  organization?: string;
  unowned?: boolean;
  allOrganizations?: boolean;
}

/** Names the scope for the rest of the transaction; every setting is transaction-local and set each time. */
async function setScope(tx: Tx, scope: Scope): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.organization', ${scope.organization ?? ""}, true),
    set_config('app.unowned', ${scope.unowned ? "on" : "off"}, true),
    set_config('app.all_organizations', ${scope.allOrganizations ? "on" : "off"}, true)`;
}

/** Runs `fn` in a transaction that sees and writes only `organization`'s rows. */
export function scoped<T>(db: Db, organization: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!organization) return Promise.reject(new Error("A query needs an organization."));
  return db.$transaction(async (tx) => {
    await setScope(tx, { organization });
    return fn(tx);
  });
}

/** Moves a transaction (one begun by acrossOrganizations, say) into one organization's rows for what follows. */
export async function enterOrganization(tx: Tx, organization: string): Promise<void> {
  if (!organization) throw new Error("A query needs an organization.");
  await setScope(tx, { organization });
}

/**
 * Runs `fn` in a transaction that may read (never write) the services, flags and audit entries of every organization:
 * the consumer route finding a credential's service, db:seed checking the database is empty, the audit retention
 * finding which organizations have old entries. Nothing else.
 */
export function acrossOrganizations<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await setScope(tx, { allOrganizations: true });
    return fn(tx);
  });
}

/**
 * Runs `fn` in a transaction that loads data (db:seed, db:import): it reads every organization's services and flags (to
 * check the database is empty) and writes `organization`'s rows, or rows without one when it is UNOWNED.
 */
export function forLoading<T>(db: Db, organization: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await setScope(tx, { organization, unowned: organization === UNOWNED, allOrganizations: true });
    return fn(tx);
  });
}

/** How many rows of each kind assignUnownedRows gave to the organization. */
export interface AssignedRows {
  services: number;
  flags: number;
  bindings: number;
  auditEntries: number;
  settings: number;
}

/**
 * Gives every unowned row ("") to `organization`, in one transaction. Services, flags and bindings move in one
 * statement: each binding's composite keys name its flag's and its service's organization, so moving them one table
 * at a time would break a key in between. A settings row of "" is dropped when the organization already has its own.
 */
export async function assignUnownedRows(db: Db, organization: string): Promise<AssignedRows> {
  if (organization === UNOWNED) throw new Error("The default organization cannot be empty.");
  return db.$transaction(async (tx) => {
    // Sees the unowned rows and this organization's; writes only this organization's (the claim's new values).
    await setScope(tx, { organization, unowned: true });
    const [moved] = await tx.$queryRaw<[{ services: bigint; flags: bigint; bindings: bigint }]>`
      WITH s AS (UPDATE "Service" SET "organization" = ${organization} WHERE "organization" = ${UNOWNED} RETURNING 1),
           f AS (UPDATE "Flag" SET "organization" = ${organization} WHERE "organization" = ${UNOWNED} RETURNING 1),
           b AS (UPDATE "FlagServiceBinding" SET "organization" = ${organization} WHERE "organization" = ${UNOWNED} RETURNING 1)
      SELECT (SELECT count(*) FROM s) AS services, (SELECT count(*) FROM f) AS flags, (SELECT count(*) FROM b) AS bindings`;
    const auditEntries = await tx.auditLogEntry.updateMany({ where: { organization: UNOWNED }, data: { organization } });
    let settings = 0;
    for (const table of ["NotificationSettings", "RuleSettings"] as const) {
      settings += await tx.$executeRawUnsafe(
        `UPDATE "${table}" SET "organization" = $1 WHERE "organization" = $2 AND NOT EXISTS (SELECT 1 FROM "${table}" WHERE "organization" = $1)`,
        organization,
        UNOWNED,
      );
      await tx.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "organization" = $1`, UNOWNED);
    }
    return { services: Number(moved.services), flags: Number(moved.flags), bindings: Number(moved.bindings), auditEntries: auditEntries.count, settings };
  });
}

/** At start-up, gives the rows written before organizations (or by db:seed and db:import) to the default organization. */
@Injectable()
export class UnownedRows implements OnApplicationBootstrap {
  private readonly logger = new Logger(UnownedRows.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    const organization = defaultOrganization();
    const assigned = await assignUnownedRows(this.prisma, organization);
    const total = Object.values(assigned).reduce((sum, n) => sum + n, 0);
    if (total === 0) return;
    const parts = Object.entries(assigned).map(([kind, n]) => `${n} ${kind}`);
    this.logger.log(`Gave ${parts.join(", ")} without an organization to the default organization ${organization}`);
  }
}

/** What deleteOrganization removed, or would remove with a dry run. */
export interface RemovedRows {
  flags: number;
  services: number;
  bindings: number;
  auditEntries: number;
  settings: number;
  sessions: number;
  /** Sessions in another organization that listed this one among those the person may switch to. */
  sessionsNarrowed: number;
}

const ALIAS = /^[a-z0-9][a-z0-9._-]{0,62}$/;

/** Why deleteOrganization refused: the operator's mistake, nothing was read or removed. */
export class OrganizationRemovalRefused extends Error {}

/**
 * Deletes a suite organization's rows (dbqm45/pdi docs/plan-usuwanie-organizacji.md, step 3): its flags (their
 * environments and bindings go with them), services (with their check-ins), audit entries and settings, in one
 * transaction under its own scope, then its sessions. A session elsewhere that lists it among the organizations the person
 * may switch to loses that entry. Only the suite's operator runs it (src/db/delete-organization.ts), after DI Identity's
 * `org freeze`: no sign-in carries the organization any more, so nothing writes it again. The default organization is
 * refused; a dry run only counts; a second run finds nothing.
 */
export async function deleteOrganization(
  db: Db,
  organization: string,
  { dryRun, defaultOrganization: home }: { dryRun: boolean; defaultOrganization: string | undefined },
): Promise<RemovedRows> {
  if (!ALIAS.test(organization)) throw new OrganizationRemovalRefused("The organization alias is lowercase letters, digits, dot, dash and underscore.");
  if (!home) throw new OrganizationRemovalRefused("OIDC_ORGANIZATION is not set: without the suite's organizations there is nothing to delete.");
  if (organization === home || organization === NO_SUITE_ORGANIZATION)
    throw new OrganizationRemovalRefused(`${organization} is the default organization: it is never deleted.`);
  return db.$transaction(async (tx) => {
    await setScope(tx, { organization });
    const where = { organization };
    const listed = `[{"organization": ${JSON.stringify(organization)}}]`;
    const counts = {
      flags: await tx.flag.count({ where }),
      services: await tx.service.count({ where }),
      bindings: await tx.flagServiceBinding.count({ where }),
      auditEntries: await tx.auditLogEntry.count({ where }),
      settings: (await tx.notificationSettings.count({ where })) + (await tx.ruleSettings.count({ where })),
      sessions: await tx.session.count({ where }),
      sessionsNarrowed: Number(
        (
          await tx.$queryRaw<[{ n: bigint }]>`SELECT count(*) AS n FROM "Session"
            WHERE "organization" IS DISTINCT FROM ${organization} AND "organizations" @> ${listed}::jsonb`
        )[0].n,
      ),
    };
    if (dryRun) return counts;
    // Flags first: a binding keeps its service (onDelete: Restrict), and goes with its flag.
    await tx.flag.deleteMany({ where });
    await tx.service.deleteMany({ where });
    await tx.auditLogEntry.deleteMany({ where });
    await tx.notificationSettings.deleteMany({ where });
    await tx.ruleSettings.deleteMany({ where });
    await tx.session.deleteMany({ where });
    await tx.$executeRaw`UPDATE "Session" SET "organizations" =
        (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements("organizations") e WHERE e->>'organization' <> ${organization})
      WHERE "organization" IS DISTINCT FROM ${organization} AND "organizations" @> ${listed}::jsonb`;
    return counts;
  });
}
