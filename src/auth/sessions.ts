import { Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type { Role } from "@shipscope/shared/types";
import { hashToken } from "../flags/sdk-auth.js";
import { defaultOrganization } from "../organization.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { authConfig, ORGANIZATION_ALIAS, type OrganizationMembership, type SessionUser } from "./auth-config.js";

export const SESSION_COOKIE = "ssf_session";
export const LOGIN_COOKIE = "ssf_login";

/**
 * The cookie names. On https they carry the __Host- prefix: the browser then accepts them only with Secure, Path=/
 * and no Domain, so a sibling subdomain cannot set or shadow them (cookie tossing).
 */
export function cookieNames(secure: boolean) {
  const prefix = secure ? "__Host-" : "";
  return { session: `${prefix}${SESSION_COOKIE}`, login: `${prefix}${LOGIN_COOKIE}` };
}

/** The value of one cookie from a Cookie header. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of header?.split(";") ?? []) {
    const eq = part.indexOf("=");
    if (eq <= 0 || part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return undefined; // malformed: as if not sent
    }
  }
  return undefined;
}

/** A Set-Cookie value: HttpOnly and SameSite=Lax always (Lax still sends it on the provider's redirect back), Secure on https. */
export function cookie(name: string, value: string, options: { maxAgeSeconds: number; secure: boolean }): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${options.maxAgeSeconds}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(options.secure ? ["Secure"] : []),
  ].join("; ");
}

const ROLES: readonly Role[] = ["viewer", "editor", "admin"];

/** The memberships a session row keeps, checked; anything malformed is left out. */
export function parseMemberships(value: unknown): OrganizationMembership[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((m: unknown) => {
    const { organization, role } = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
    return typeof organization === "string" && ORGANIZATION_ALIAS.test(organization) && ROLES.includes(role as Role)
      ? [{ organization, role: role as Role }]
      : [];
  });
}

interface SessionRow {
  username: string;
  name: string;
  email: string | null;
  role: Role;
  breakGlass: boolean;
  organization: string | null;
  organizations: unknown;
}

/**
 * The person of a session row. A session older than organizations works in the default organization with its role; a
 * row whose organization is not among its memberships keeps only the organization and role it names.
 */
function userOf(session: SessionRow): SessionUser {
  const organization = session.organization ?? defaultOrganization();
  const listed = parseMemberships(session.organizations);
  const organizations = listed.some((m) => m.organization === organization) ? listed : [{ organization, role: session.role }];
  return {
    username: session.username,
    name: session.name,
    ...(session.email ? { email: session.email } : {}),
    role: session.role,
    ...(session.breakGlass ? { breakGlass: true } : {}),
    organization,
    organizations,
  };
}

/** Server-side sessions of signed-in users; the cookie carries a random token, the database only its SHA-256. */
@Injectable()
export class Sessions {
  /** Cookies are Secure, and __Host- prefixed, when the dashboard is served over https. */
  readonly secure = authConfig().appUrl.protocol === "https:";
  readonly names = cookieNames(this.secure);

  constructor(private readonly prisma: PrismaService) {}

  /** The session token the request's cookies carry. */
  tokenOf(cookieHeader: string | undefined): string | undefined {
    return readCookie(cookieHeader, this.names.session);
  }

  /** The Set-Cookie value that hands the browser a session token; an empty token with 0 seconds removes it. */
  sessionCookie(token: string, maxAgeSeconds: number): string {
    return cookie(this.names.session, token, { maxAgeSeconds, secure: this.secure });
  }

  /**
   * Starts a session and returns its token. Also deletes expired sessions, so they do not pile up. `subject` is the
   * provider's sub, kept for the suite's app switcher (suiteSubject).
   */
  async create(user: SessionUser, idToken: string | undefined, ttlMs: number, now = new Date(), subject?: string): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await this.prisma.session.deleteMany({ where: { expiresAt: { lt: now } } });
    await this.prisma.session.create({
      data: {
        id: hashToken(token),
        username: user.username,
        name: user.name,
        role: user.role,
        breakGlass: user.breakGlass ?? false,
        organization: user.organization,
        organizations: user.organizations.map(({ organization, role }) => ({ organization, role })),
        email: user.email ?? null,
        idToken: idToken ?? null,
        subject: subject ?? null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + ttlMs),
      },
    });
    return token;
  }

  /** The user of a live session, or null for a missing, unknown or expired token. */
  async find(token: string | undefined, now = new Date()): Promise<SessionUser | null> {
    if (!token) return null;
    const session = await this.prisma.session.findUnique({ where: { id: hashToken(token) } });
    if (!session || session.expiresAt <= now) return null;
    return userOf(session);
  }

  /**
   * Moves a live session into another of the person's organizations, with the role they have there. Null when the
   * session is gone or the person is not a member of that organization: the list comes from the sign-in, never from the
   * request.
   */
  async switchOrganization(token: string | undefined, organization: string, now = new Date()): Promise<SessionUser | null> {
    if (!token) return null;
    const id = hashToken(token);
    const session = await this.prisma.session.findUnique({ where: { id } });
    if (!session || session.expiresAt <= now) return null;
    const membership = userOf(session).organizations.find((m) => m.organization === organization);
    if (!membership) return null;
    const updated = await this.prisma.session.update({ where: { id }, data: { organization, role: membership.role } });
    return userOf(updated);
  }

  /** The provider's subject of a live session signed in through the provider; null for break-glass, an older session or none. */
  async suiteSubject(token: string | undefined, now = new Date()): Promise<string | null> {
    if (!token) return null;
    const session = await this.prisma.session.findUnique({ where: { id: hashToken(token) }, select: { subject: true, breakGlass: true, expiresAt: true } });
    return session && session.expiresAt > now && !session.breakGlass ? session.subject : null;
  }

  /** Ends the session; returns its ID token for the provider's sign-out. */
  async end(token: string | undefined): Promise<string | null> {
    if (!token) return null;
    const id = hashToken(token);
    const session = await this.prisma.session.findUnique({ where: { id }, select: { idToken: true } });
    await this.prisma.session.deleteMany({ where: { id } });
    return session?.idToken ?? null;
  }
}
