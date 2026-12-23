import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { FLAG_INCLUDE, SERVICE_INCLUDE, toAuditEntry, toDbReadMode, toFlag, toService } from "./flag-mapper.js";
import { encodeAuditCursor, type BindingPatch, type CreateFlagInput, type FlagPatch, type ParsedAuditQuery, type RegisterServiceInput } from "./flags.input.js";
import { CREDENTIAL_GRACE_MS, hashToken, newServiceToken } from "./sdk-auth.js";
import { canDisable, canEnable, canRetire, DEFAULT_STALE_THRESHOLD_DAYS } from "@shipscope/shared/rules";
import { checkWebhookUrl, maskWebhookUrl, type Lookup } from "./webhook.js";
import { acrossOrganizations, defaultOrganization, scoped } from "../organization.js";
import {
  ENVIRONMENTS,
  type AuditLogEntry,
  type AuditLogPage,
  type Environment,
  type Flag,
  type NotificationSettings,
  type RuleSettings,
  type Service,
} from "@shipscope/shared/types";

/** A service and its new credential: the only time the credential is shown. */
export interface IssuedCredential {
  service: Service;
  token: string;
}

type Db = PrismaService | Prisma.TransactionClient;

/** A service's check-in is stored at most this often, so services polling every few seconds cost no extra writes. */
const CHECK_IN_INTERVAL_MS = 30_000;

/**
 * Serializes an organization's flag state changes (with hashtext(organization) as the second key): the rules read all
 * of its flags, so two concurrent toggles must not interleave. Organizations do not wait for each other.
 */
const STATE_LOCK = 4_242_001;

/**
 * A new row's id. The default organization keeps the ids of before organizations (`flag-<key>`); in any other one the
 * id also names the organization, after a "~" that neither keys nor aliases use, so the same key in two organizations
 * never asks for the same id (ids are unique in the whole database, and RLS hides the other organization's rows).
 */
export function rowId(prefix: "flag" | "svc", organization: string, key: string): string {
  return organization === defaultOrganization() ? `${prefix}-${key}` : `${prefix}-${key}~${organization}`;
}

export function newAuditId(): string {
  return `srv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

@Injectable()
export class FlagsService {
  private readonly logger = new Logger(FlagsService.name);

  // Every method takes the organization it works in and runs its queries through scoped() (or locked()), which names
  // it to PostgreSQL's row-level security; the queries name it too, so a mistake in either still shows nothing of
  // another organization.

  constructor(private readonly prisma: PrismaService) {}

  async listFlags(organization: string): Promise<Flag[]> {
    return scoped(this.prisma, organization, (tx) => this.flagsIn(tx, organization));
  }

  private async flagsIn(db: Db, organization: string): Promise<Flag[]> {
    const rows = await db.flag.findMany({ where: { organization }, include: FLAG_INCLUDE, orderBy: { seq: "desc" } });
    return rows.map(toFlag);
  }

  async listServices(organization: string): Promise<Service[]> {
    const rows = await scoped(this.prisma, organization, (tx) =>
      tx.service.findMany({ where: { organization }, include: SERVICE_INCLUDE, orderBy: { seq: "asc" } }),
    );
    return rows.map((row) => toService(row));
  }

  /** One page of the audit log, newest first, filtered; `nextCursor` continues it with older entries. */
  async listAuditLog(organization: string, query: ParsedAuditQuery = { limit: 50 }): Promise<AuditLogPage> {
    const { limit, before, flagKey, serviceKey, action, actor, q } = query;
    const where: Prisma.AuditLogEntryWhereInput = {
      organization,
      flagKey,
      serviceKey,
      action,
      actor,
      AND: [
        // Keyset pagination on the sort order, so entries written meanwhile do not shift the pages.
        before ? { OR: [{ timestamp: { lt: before.timestamp } }, { timestamp: before.timestamp, seq: { lt: before.seq } }] } : {},
        q
          ? {
              OR: (["actor", "flagKey", "serviceKey", "note"] as const).map((field) => ({ [field]: { contains: q, mode: "insensitive" as const } })),
            }
          : {},
      ],
    };
    const rows = await scoped(this.prisma, organization, (tx) =>
      tx.auditLogEntry.findMany({ where, orderBy: [{ timestamp: "desc" }, { seq: "desc" }], take: limit + 1 }),
    );
    const page: AuditLogPage = { entries: rows.slice(0, limit).map(toAuditEntry) };
    const last = rows[limit - 1];
    if (rows.length > limit && last) page.nextCursor = encodeAuditCursor(last);
    return page;
  }

  /** Consumer view: `{ flagKey: boolean }` for one environment, optionally only flags bound to a service. */
  async evaluate(organization: string, env: Environment, serviceKey?: string): Promise<Record<string, boolean>> {
    return scoped(this.prisma, organization, async (tx) => {
      const service = serviceKey ? await tx.service.findUnique({ where: { organization_key: { organization, key: serviceKey } } }) : null;
      if (serviceKey && !service) throw new NotFoundException(`Unknown service "${serviceKey}".`);
      const rows = await tx.flag.findMany({
        where: { organization, ...(service ? { services: { some: { serviceId: service.id } } } : {}) },
        select: { key: true, environments: { where: { environment: env }, select: { enabled: true } } },
        orderBy: { seq: "desc" },
      });
      return Object.fromEntries(rows.map((f) => [f.key, f.environments[0]?.enabled ?? false]));
    });
  }

  /**
   * The service a credential digest belongs to, with its organization: its current credential, or the previous one
   * while the rotation grace period lasts. Read across organizations (digests are unique), since the consumer route
   * learns the organization from the credential.
   */
  serviceByToken(tokenHash: string): Promise<{ id: string; key: string; organization: string } | null> {
    return acrossOrganizations(this.prisma, (tx) =>
      tx.service.findFirst({
        where: { OR: [{ tokenHash }, { previousTokenHash: tokenHash, previousTokenExpiresAt: { gt: new Date() } }] },
        select: { id: true, key: true, organization: true },
      }),
    );
  }

  /** Records that a service read its flags for `env`. Never fails the read: a lost check-in only makes the service look quieter. */
  async recordCheckIn(organization: string, serviceId: string, env: Environment): Promise<void> {
    const now = new Date();
    const due = new Date(now.getTime() - CHECK_IN_INTERVAL_MS);
    try {
      // One statement: insert, or move the time forward only when the stored one is older than the interval.
      await scoped(
        this.prisma,
        organization,
        (tx) => tx.$executeRaw`
          INSERT INTO "ServiceCheckIn" ("serviceId", "environment", "at") VALUES (${serviceId}, ${env}::"Environment", ${now})
          ON CONFLICT ("serviceId", "environment") DO UPDATE SET "at" = EXCLUDED."at" WHERE "ServiceCheckIn"."at" < ${due}`,
      );
    } catch (err) {
      this.logger.warn(`Could not record the check-in of service ${serviceId}: ${(err as Error).message}`);
    }
  }

  async registerService(organization: string, input: RegisterServiceInput, actor: string): Promise<IssuedCredential> {
    const token = newServiceToken();
    const row = await this.locked(organization, async (tx) => {
      const id = rowId("svc", organization, input.key);
      if (await tx.service.findFirst({ where: { OR: [{ organization, key: input.key }, { id }] } }))
        throw new ConflictException(`A service with the key "${input.key}" already exists.`);
      const now = new Date();
      const created = await tx.service.create({
        include: SERVICE_INCLUDE,
        data: {
          id,
          organization,
          key: input.key,
          name: input.name,
          registeredAt: now,
          registeredBy: actor,
          tokenHash: hashToken(token),
          credentialLastRotated: now,
        },
      });
      await this.audit(tx, organization, { actor, action: "service-registered", serviceKey: input.key });
      return created;
    });
    return { service: toService(row), token };
  }

  /**
   * Issues a new credential. The one it replaces keeps working for CREDENTIAL_GRACE_MS so the service can be redeployed,
   * unless `revokePrevious` (a leaked credential) ends it at once. A credential older than that is always ended.
   */
  async rotateCredential(organization: string, serviceId: string, revokePrevious: boolean, actor: string): Promise<IssuedCredential> {
    const token = newServiceToken();
    const row = await this.locked(organization, async (tx) => {
      const current = await tx.service.findUnique({ where: { id_organization: { id: serviceId, organization } } });
      if (!current) throw new NotFoundException(`Service "${serviceId}" not found.`);
      const now = new Date();
      const keepPrevious = current.tokenHash !== null && !revokePrevious;
      const until = new Date(now.getTime() + CREDENTIAL_GRACE_MS);
      const updated = await tx.service.update({
        include: SERVICE_INCLUDE,
        where: { id_organization: { id: serviceId, organization } },
        data: {
          tokenHash: hashToken(token),
          previousTokenHash: keepPrevious ? current.tokenHash : null,
          previousTokenExpiresAt: keepPrevious ? until : null,
          credentialLastRotated: now,
        },
      });
      const note = !current.tokenHash
        ? "first credential issued"
        : keepPrevious
          ? `previous credential works until ${until.toISOString()}`
          : "previous credential revoked";
      await this.audit(tx, organization, { actor, action: "credential-rotated", serviceKey: current.key, note });
      return updated;
    });
    return { service: toService(row), token };
  }

  /**
   * Runs `fn` in a transaction scoped to the organization and holding its STATE_LOCK: every write that a rule (which
   * reads all of the organization's flags) depends on goes here.
   */
  private locked<T>(organization: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return scoped(this.prisma, organization, async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${STATE_LOCK}::int, hashtext(${organization}))::text`;
      return fn(tx);
    });
  }

  /** A flag's unique key: its key within the organization. */
  private flagKey(organization: string, key: string) {
    return { organization_key: { organization, key } };
  }

  private async flagByKey(db: Db, organization: string, key: string): Promise<Flag> {
    const row = await db.flag.findUnique({ where: this.flagKey(organization, key), include: FLAG_INCLUDE });
    if (!row) throw new NotFoundException(`Flag "${key}" not found.`);
    return toFlag(row);
  }

  async createFlag(organization: string, input: CreateFlagInput, actor: string): Promise<Flag> {
    return this.locked(organization, async (tx) => {
      const id = rowId("flag", organization, input.key);
      if (await tx.flag.findFirst({ where: { OR: [{ organization, key: input.key }, { id }] } }))
        throw new ConflictException(`A flag with the key "${input.key}" already exists.`);
      if (input.dependsOn && !(await tx.flag.findUnique({ where: this.flagKey(organization, input.dependsOn) }))) {
        throw new BadRequestException(`"dependsOn" names a flag that does not exist: "${input.dependsOn}".`);
      }
      const services = await tx.service.findMany({ where: { organization, id: { in: input.serviceIds } } });
      const missing = input.serviceIds.filter((id) => !services.some((s) => s.id === id));
      if (missing.length) throw new BadRequestException(`Unknown service id${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`);

      const now = new Date();
      await tx.flag.create({
        data: {
          id,
          organization,
          key: input.key,
          description: input.description,
          type: input.type,
          createdAt: now,
          createdBy: actor,
          dependsOn: input.dependsOn ?? null,
          owner: input.owner ?? actor,
          reviewBy: input.reviewBy ? new Date(input.reviewBy) : null,
          tags: input.tags,
          environments: { create: ENVIRONMENTS.map((environment) => ({ environment, enabled: false, updatedAt: now, updatedBy: actor })) },
          services: {
            create: input.serviceIds.map((serviceId, position) => ({ serviceId, position, readMode: "runtime" as const })),
          },
        },
      });
      await this.audit(tx, organization, { actor, action: "flag-created", flagKey: input.key });
      for (const serviceId of input.serviceIds) {
        await this.audit(tx, organization, {
          actor,
          action: "service-assigned",
          flagKey: input.key,
          serviceKey: services.find((s) => s.id === serviceId)!.key,
        });
      }
      return this.flagByKey(tx, organization, input.key);
    });
  }

  async updateFlag(organization: string, flagKey: string, patch: FlagPatch, actor: string): Promise<Flag> {
    return this.locked(organization, async (tx) => {
      await this.flagByKey(tx, organization, flagKey);
      await tx.flag.update({
        where: this.flagKey(organization, flagKey),
        data: {
          description: patch.description,
          owner: patch.owner,
          reviewBy: patch.reviewBy === undefined ? undefined : patch.reviewBy && new Date(patch.reviewBy),
          tags: patch.tags,
          notify: patch.notify,
        },
      });
      await this.audit(tx, organization, { actor, action: "flag-updated", flagKey, note: `updated ${Object.keys(patch).join(", ")}` });
      return this.flagByKey(tx, organization, flagKey);
    });
  }

  async updateBinding(organization: string, flagKey: string, serviceId: string, patch: BindingPatch, actor: string): Promise<Flag> {
    return this.locked(organization, async (tx) => {
      const flag = await this.flagByKey(tx, organization, flagKey);
      const binding = await tx.flagServiceBinding.findUnique({ where: { flagId_serviceId: { flagId: flag.id, serviceId } }, include: { service: true } });
      if (!binding) throw new NotFoundException(`Flag "${flagKey}" is not assigned to service "${serviceId}".`);
      await tx.flagServiceBinding.update({
        where: { flagId_serviceId: { flagId: flag.id, serviceId } },
        data: {
          readMode: patch.readMode && toDbReadMode(patch.readMode),
          buildTimeValues: patch.buildTimeValues,
          removedFromCode: patch.removedFromCode,
        },
      });
      await this.audit(tx, organization, {
        actor,
        action: "binding-updated",
        flagKey,
        serviceKey: binding.service.key,
        note: `updated ${Object.keys(patch).join(", ")}`,
      });
      return this.flagByKey(tx, organization, flagKey);
    });
  }

  /** Removes a flag, only when that cannot change any service's behaviour (rule 5, canRetire). */
  async retireFlag(organization: string, flagKey: string, actor: string): Promise<void> {
    await this.locked(organization, async (tx) => {
      const flags = await this.flagsIn(tx, organization);
      const flag = flags.find((f) => f.key === flagKey);
      if (!flag) throw new NotFoundException(`Flag "${flagKey}" not found.`);
      const services = await tx.service.findMany({ where: { organization }, select: { id: true, key: true } });
      const check = canRetire(flag, flags, (id) => services.find((s) => s.id === id)?.key ?? id);
      if (!check.allowed) throw new ConflictException(check.blockers.join(" "));
      await tx.flag.delete({ where: this.flagKey(organization, flagKey) });
      await this.audit(tx, organization, { actor, action: "flag-retired", flagKey });
    });
  }

  async setEnvironment(organization: string, flagKey: string, env: Environment, enabled: boolean, actor: string): Promise<Flag> {
    const result = await this.locked(organization, async (tx) => {
      const flags = await this.flagsIn(tx, organization);
      const flag = flags.find((f) => f.key === flagKey);
      if (!flag) throw new NotFoundException(`Flag "${flagKey}" not found.`);
      const current = flag.environments[env].enabled;
      if (current === enabled) return { flag };

      const check = enabled ? canEnable(flag, env, flags) : canDisable(flag, env, flags);
      if (!check.allowed) {
        // Committed although the request fails: blocked attempts belong in the audit log too.
        await this.audit(tx, organization, { actor, action: "promotion-blocked", flagKey, environment: env, note: check.reason });
        return { flag, blocked: check.reason };
      }

      const state = { enabled, updatedAt: new Date().toISOString(), updatedBy: actor };
      await tx.flagEnvironment.update({ where: { flagId_environment: { flagId: flag.id, environment: env } }, data: state });
      await this.audit(tx, organization, {
        actor,
        action: enabled ? "env-enabled" : "env-disabled",
        flagKey,
        environment: env,
        from: current ? "on" : "off",
        to: enabled ? "on" : "off",
      });
      return { flag: { ...flag, environments: { ...flag.environments, [env]: state } }, changed: true };
    });

    if (result.blocked) throw new ConflictException(result.blocked);
    if (result.changed && env === "prod")
      void this.notifyChange(organization, result.flag, `:rotating_light: *${flagKey}* was turned *${enabled ? "ON" : "OFF"}* in *PROD* by ${actor}`);
    return result.flag;
  }

  /** DNS lookup used to vet webhook hosts; tests replace it. */
  webhookLookup: Lookup | undefined;

  async getRuleSettings(organization: string): Promise<RuleSettings> {
    const row = await scoped(this.prisma, organization, (tx) => tx.ruleSettings.findUnique({ where: { organization } }));
    return { staleThresholdDays: row?.staleThresholdDays ?? DEFAULT_STALE_THRESHOLD_DAYS };
  }

  /** Stores the thresholds and notes the change in the audit log (nothing when unchanged). */
  async setRuleSettings(organization: string, input: RuleSettings, actor: string): Promise<RuleSettings> {
    return scoped(this.prisma, organization, async (tx) => {
      const before = (await tx.ruleSettings.findUnique({ where: { organization } }))?.staleThresholdDays ?? DEFAULT_STALE_THRESHOLD_DAYS;
      if (before === input.staleThresholdDays) return input;
      await tx.ruleSettings.upsert({ where: { organization }, create: { organization, ...input }, update: input });
      await this.audit(tx, organization, { actor, action: "settings-updated", note: `stale threshold ${before} → ${input.staleThresholdDays} days` });
      return input;
    });
  }

  /** The organization's stored settings; NOTIFY_WEBHOOK_URL is the default organization's webhook until it saves its own. */
  private async storedNotifications(organization: string): Promise<NotificationSettings> {
    const row = await scoped(this.prisma, organization, (tx) => tx.notificationSettings.findUnique({ where: { organization } }));
    if (row) return { enabled: row.enabled, webhookUrl: row.webhookUrl };
    return { enabled: false, webhookUrl: organization === defaultOrganization() ? (process.env.NOTIFY_WEBHOOK_URL ?? "") : "" };
  }

  /** The settings as the API shows them: the webhook URL is a secret, so only a masked form leaves the server. */
  async getNotifications(organization: string): Promise<NotificationSettings> {
    const stored = await this.storedNotifications(organization);
    return { enabled: stored.enabled, webhookUrl: maskWebhookUrl(stored.webhookUrl) };
  }

  /** Sending the masked URL back unchanged keeps the stored one, so the settings form can save `enabled` alone. */
  async setNotifications(organization: string, input: Partial<NotificationSettings>, actor: string): Promise<NotificationSettings> {
    const stored = await this.storedNotifications(organization);
    const webhookUrl = input.webhookUrl === undefined || input.webhookUrl === maskWebhookUrl(stored.webhookUrl) ? stored.webhookUrl : input.webhookUrl;
    const next = { enabled: input.enabled ?? stored.enabled, webhookUrl };
    if (next.enabled && !next.webhookUrl) throw new BadRequestException("A webhook URL is required to enable notifications.");
    if (next.webhookUrl && next.webhookUrl !== stored.webhookUrl) {
      try {
        await checkWebhookUrl(next.webhookUrl, this.webhookLookup);
      } catch (err) {
        throw new BadRequestException((err as Error).message);
      }
    }
    const changes = [
      ...(next.enabled !== stored.enabled ? [`notifications ${next.enabled ? "on" : "off"}`] : []),
      ...(next.webhookUrl !== stored.webhookUrl ? [next.webhookUrl ? `webhook URL set to ${maskWebhookUrl(next.webhookUrl)}` : "webhook URL removed"] : []),
    ];
    await scoped(this.prisma, organization, async (tx) => {
      await tx.notificationSettings.upsert({ where: { organization }, create: { organization, ...next }, update: next });
      if (changes.length) await this.audit(tx, organization, { actor, action: "settings-updated", note: changes.join(", ") });
    });
    return { enabled: next.enabled, webhookUrl: maskWebhookUrl(next.webhookUrl) };
  }

  async testNotification(organization: string): Promise<{ ok: boolean; error?: string }> {
    return this.send((await this.storedNotifications(organization)).webhookUrl, "Test message from ShipScope Flags");
  }

  /**
   * Records a security event (a break-glass sign-in or a failed attempt) in the audit log and announces it on the
   * webhook whenever one is set, even with notifications off: an Admin must hear about it either way.
   */
  async recordSecurityEvent(organization: string, entry: Omit<AuditLogEntry, "id" | "timestamp">, message: string): Promise<void> {
    await this.auditAlone(organization, entry);
    const { webhookUrl } = await this.storedNotifications(organization);
    if (!webhookUrl) return;
    void this.send(webhookUrl, message, this.notificationRetryDelaysMs).then(async (result) => {
      if (!result.ok) await this.auditAlone(organization, { actor: "shipscope", action: "notification-failed", note: `${entry.action}: ${result.error}` });
    });
  }

  /** Waits before the 2nd and 3rd attempt of a notification; tests shorten them. */
  notificationRetryDelaysMs = [2_000, 10_000];

  /**
   * Notifies about a prod change when notifications are on for all flags or for this one. Retries a failed send;
   * when every attempt fails, the audit log says so (the change itself stands).
   */
  private async notifyChange(organization: string, flag: Flag, text: string): Promise<void> {
    const settings = await this.storedNotifications(organization);
    if (!settings.enabled && !flag.notify) return;
    const result = await this.send(settings.webhookUrl, text, this.notificationRetryDelaysMs);
    if (!result.ok) {
      await this.auditAlone(organization, { actor: "shipscope", action: "notification-failed", flagKey: flag.key, environment: "prod", note: result.error });
    }
  }

  /** Posts `text` to the webhook; a network error, 429 or 5xx is retried after each of `retryDelaysMs`. */
  private async send(webhookUrl: string, text: string, retryDelaysMs: number[] = []): Promise<{ ok: boolean; error?: string }> {
    if (!webhookUrl) return { ok: false, error: "no webhook URL" };
    for (let attempt = 0; ; attempt++) {
      let retryable = true;
      try {
        // Checked again on every send: the host's DNS may now point somewhere it did not when the URL was saved.
        const url = await checkWebhookUrl(webhookUrl, this.webhookLookup).catch((err: Error) => {
          retryable = false;
          throw err;
        });
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
          signal: AbortSignal.timeout(4000),
          redirect: "manual", // a redirect could point into the internal network
        });
        if (res.ok) return { ok: true };
        retryable = res.status === 429 || res.status >= 500;
        throw new Error(`HTTP ${res.status}`);
      } catch (err) {
        const error = (err as Error).message;
        const delay = retryDelaysMs[attempt];
        if (!retryable || delay === undefined) {
          this.logger.warn(`Notification failed after ${attempt + 1} attempt(s): ${error}`);
          return { ok: false, error };
        }
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  private async audit(db: Db, organization: string, entry: Omit<AuditLogEntry, "id" | "timestamp">): Promise<void> {
    await db.auditLogEntry.create({ data: { ...entry, id: newAuditId(), organization, timestamp: new Date().toISOString() } });
  }

  /** An audit entry in a transaction of its own. */
  private auditAlone(organization: string, entry: Omit<AuditLogEntry, "id" | "timestamp">): Promise<void> {
    return scoped(this.prisma, organization, (tx) => this.audit(tx, organization, entry));
  }
}
