import type { OrganizationMembership, Role, SignedInUser } from "@shipscope/shared/types";
import { NO_SUITE_ORGANIZATION } from "../organization.js";

export type { OrganizationMembership, SignedInUser };

/** The signed-in person of a session: `role` is the role in `organization`, one of `organizations`. */
export type SessionUser = SignedInUser & { organization: string; organizations: OrganizationMembership[] };

/** An organization alias as the suite's contract writes it (applications.schema.json); anything else is not one. */
export const ORGANIZATION_ALIAS = /^[a-z0-9][a-z0-9-]{0,62}$/;

// Sign-in to the dashboard and the management API through any OpenID Connect provider (Keycloak, Entra ID, Okta,
// Google, …): authorization code flow with PKCE, run by the API, which then keeps a server-side session. The browser
// never sees a token from the provider, only an HttpOnly session cookie. Settings come from the environment
// (.env.example); a missing or malformed one stops the API at start-up.

export interface AuthConfig {
  /** Public address of the dashboard, e.g. https://flags.example.com; the provider redirects back to <appUrl>/api/auth/callback. */
  appUrl: URL;
  issuer: string;
  /** Where the API reads the provider's metadata, when it reaches the provider at another address than the browser does. */
  discoveryUrl?: URL;
  clientId: string;
  clientSecret: string;
  /** Scopes asked for at sign-in; with an organization, "organization:*" is added (see withOrganizationScope). */
  scopes: string;
  /** Allows http:// for the provider: only for a local test provider (docker compose). */
  allowHttp: boolean;
  /** Claim holding the user's roles or groups; a dotted path such as "realm_access.roles" reaches into objects. With an organization, read inside its entry of the organization claim. */
  rolesClaim: string;
  adminRoles: string[];
  editorRoles: string[];
  /** When not empty, only users with one of these (or an editor or admin role) may sign in; else everyone the provider lets through is a viewer. */
  viewerRoles: string[];
  /**
   * When set, the provider is shared by several organizations, such as the Delivery Intelligence Suite identity service
   * (Keycloak Organizations): a person works in each organization the organization claim gives them a role in, and this
   * one is the default organization (src/organization.ts), the one a member of it starts in.
   */
  organization?: string;
  /**
   * Claim with the user's organizations (a dotted path; default "organization", as the suite identity service names it):
   * a list of aliases, or an object keyed by alias whose entries carry the roles in that organization. With an
   * organization set, roles come only from each organization's own entry (see rolesIn).
   */
  organizationClaim: string;
  sessionTtlMs: number;
}

const list = (raw: string | undefined, fallback: string[]) =>
  raw?.trim()
    ? raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : fallback;

function url(name: string, raw: string | undefined): URL {
  try {
    const value = new URL(raw!);
    if (value.protocol === "https:" || value.protocol === "http:") return value;
  } catch {
    // reported below
  }
  throw new Error(`${name} must be an http(s) URL, not "${raw ?? ""}".`);
}

/**
 * The scopes with "organization:*" added: the suite identity service puts the organization claim into the token for a
 * person in several organizations only when asked for, and "organization:*" works with both of its shapes (a list of
 * aliases today, an object with the roles per organization later). Left as is when the scopes already ask for an
 * organization scope: "organization:<alias>" together with "organization:*" is an invalid_scope.
 */
export function withOrganizationScope(scopes: string): string {
  const parts = scopes.split(/\s+/).filter(Boolean);
  return parts.some((s) => s === "organization" || s.startsWith("organization:")) ? parts.join(" ") : [...parts, "organization:*"].join(" ");
}

/** The sign-in settings from the environment. Throws a readable error on a missing or malformed one. */
export function authConfig(env = process.env): AuthConfig {
  const missing = ["APP_URL", "OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET"].filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error(`Sign-in is not configured: set ${missing.join(", ")} (see .env.example).`);
  const appUrl = url("APP_URL", env.APP_URL!.trim().replace(/\/+$/, ""));
  const issuer = url("OIDC_ISSUER", env.OIDC_ISSUER!.trim());
  const discoveryUrl = env.OIDC_DISCOVERY_URL?.trim() ? url("OIDC_DISCOVERY_URL", env.OIDC_DISCOVERY_URL.trim()) : undefined;
  const allowHttp = env.OIDC_ALLOW_HTTP === "true";
  for (const [name, value] of [
    ["OIDC_ISSUER", issuer],
    ["OIDC_DISCOVERY_URL", discoveryUrl],
  ] as const)
    if (value?.protocol === "http:" && !allowHttp) throw new Error(`${name} is http://: use https, or set OIDC_ALLOW_HTTP=true for a local test provider.`);
  const hours = Number(env.SESSION_TTL_HOURS?.trim() || 12);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24 * 30)
    throw new Error(`SESSION_TTL_HOURS must be a number of hours between 0 and 720, not "${env.SESSION_TTL_HOURS}".`);
  const organization = env.OIDC_ORGANIZATION?.trim() || undefined;
  if (organization && !ORGANIZATION_ALIAS.test(organization))
    throw new Error(`OIDC_ORGANIZATION must be an organization alias (lower-case letters, digits and hyphens), not "${organization}".`);
  const scopes = env.OIDC_SCOPES?.trim() || "openid profile email";
  return {
    appUrl,
    issuer: env.OIDC_ISSUER!.trim(),
    discoveryUrl,
    clientId: env.OIDC_CLIENT_ID!.trim(),
    clientSecret: env.OIDC_CLIENT_SECRET!.trim(),
    scopes: organization ? withOrganizationScope(scopes) : scopes,
    allowHttp,
    rolesClaim: env.OIDC_ROLES_CLAIM?.trim() || "roles",
    adminRoles: list(env.OIDC_ADMIN_ROLES, ["shipscope-admin"]),
    editorRoles: list(env.OIDC_EDITOR_ROLES, ["shipscope-editor"]),
    viewerRoles: list(env.OIDC_VIEWER_ROLES, []),
    ...(organization ? { organization } : {}),
    organizationClaim: env.OIDC_ORGANIZATION_CLAIM?.trim() || "organization",
    sessionTtlMs: hours * 60 * 60 * 1000,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** The value at a dotted path, reading only an object's own keys. */
function claimAt(claims: unknown, path: string): unknown {
  let value: unknown = claims;
  for (const part of path.split(".")) value = isRecord(value) && Object.hasOwn(value, part) ? value[part] : undefined;
  return value;
}

/** The values of a claim given by a dotted path; a single string counts as one value. */
function claimValues(claims: Record<string, unknown>, path: string): string[] {
  const value = claimAt(claims, path);
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** The user's organization aliases: the claim as a list (or one string), or the keys of the claim as an object. */
function organizationAliases(claims: Record<string, unknown>, path: string): string[] {
  const value = claimAt(claims, path);
  return isRecord(value) ? Object.keys(value) : claimValues(claims, path);
}

/**
 * The user's roles in one organization of the claim: the roles claim path (e.g. resource_access.di-release-control.roles)
 * read inside organization[<alias>] of the claim as an object keyed by alias. A claim that is a list of aliases gives no
 * roles; the plain roles claim is never read. Never the roles of another organization.
 */
function rolesIn(
  claims: Record<string, unknown>,
  organization: string,
  config: Pick<AuthConfig, "rolesClaim"> & Partial<Pick<AuthConfig, "organizationClaim">>,
): string[] {
  const organizations = claimAt(claims, config.organizationClaim ?? "organization");
  const entry = isRecord(organizations) && Object.hasOwn(organizations, organization) ? organizations[organization] : undefined;
  const value = isRecord(entry) ? claimAt(entry, config.rolesClaim) : undefined;
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Settings that work but are risky outside a local test setup; main.ts logs them at start-up. */
export function authWarnings(config: AuthConfig): string[] {
  return [
    ...(config.viewerRoles.length === 0
      ? [
          "OIDC_VIEWER_ROLES is empty: everyone the identity provider signs in can read flags, services and the audit log as a Viewer. Limit the client's users at the provider, or set OIDC_VIEWER_ROLES.",
        ]
      : []),
    ...(config.allowHttp && config.appUrl.protocol === "https:"
      ? ["OIDC_ALLOW_HTTP=true while APP_URL is https: talk to the identity provider over https too (OIDC_ALLOW_HTTP is for a local test provider)."]
      : []),
  ];
}

type ClaimsConfig = Pick<AuthConfig, "rolesClaim" | "adminRoles" | "editorRoles" | "viewerRoles"> &
  Partial<Pick<AuthConfig, "organization" | "organizationClaim">>;

/** The role the provider's role names give, or null when OIDC_VIEWER_ROLES is set and none of them is listed. */
function roleOf(names: string[], config: ClaimsConfig): Role | null {
  const roles = new Set(names);
  if (config.adminRoles.some((r) => roles.has(r))) return "admin";
  if (config.editorRoles.some((r) => roles.has(r))) return "editor";
  if (config.viewerRoles.length === 0 || config.viewerRoles.some((r) => roles.has(r))) return "viewer";
  return null;
}

/** The organizations the claim names, as valid aliases only, sorted. */
function organizationsOf(claims: Record<string, unknown>, config: ClaimsConfig): string[] {
  return [...new Set(organizationAliases(claims, config.organizationClaim ?? "organization"))].filter((alias) => ORGANIZATION_ALIAS.test(alias)).sort();
}

/**
 * The organizations the user may work in, with the role in each, sorted by alias. With an organization set (a provider
 * shared by organizations), every organization of the claim in which the user has a role, read from that organization's
 * own entry only. Without one (a generic provider), the default organization with the role of the plain roles claim.
 */
export function membershipsFromClaims(claims: Record<string, unknown>, config: ClaimsConfig): OrganizationMembership[] {
  if (!config.organization) {
    const role = roleOf(claimValues(claims, config.rolesClaim), config);
    return role ? [{ organization: NO_SUITE_ORGANIZATION, role }] : [];
  }
  return organizationsOf(claims, config).flatMap((organization) => {
    const role = roleOf(rolesIn(claims, organization, config), config);
    return role ? [{ organization, role }] : [];
  });
}

/** The user's role in one organization (by default the configured one), or null without one there (see membershipsFromClaims). */
export function roleFromClaims(
  claims: Record<string, unknown>,
  config: ClaimsConfig,
  organization = config.organization ?? NO_SUITE_ORGANIZATION,
): Role | null {
  return membershipsFromClaims(claims, config).find((m) => m.organization === organization)?.role ?? null;
}

/** Why the provider's claims do not let a user in: a member of no organization, or with a role in none. */
export type SignInRefusal = "not-member" | "no-role";

/** Why the claims keep the user out, or null when they let the user in (see membershipsFromClaims). */
export function refusalFromClaims(claims: Record<string, unknown>, config: ClaimsConfig): SignInRefusal | null {
  if (config.organization && organizationsOf(claims, config).length === 0) return "not-member";
  return membershipsFromClaims(claims, config).length ? null : "no-role";
}

/** Names the audit log uses for the system itself; a user who has one is named by email or subject instead. */
const RESERVED_USERNAMES = new Set(["break-glass", "shipscope", "api"]);

/**
 * Who the claims describe, in the organization the session starts in: the configured (default) organization when the
 * user has a role there, else the first of theirs. Null when the user may not sign in (see membershipsFromClaims).
 */
export function userFromClaims(claims: Record<string, unknown>, config: ClaimsConfig): SessionUser | null {
  const organizations = membershipsFromClaims(claims, config);
  const start = organizations.find((m) => m.organization === config.organization) ?? organizations[0];
  if (!start) return null;
  const str = (key: string) => (typeof claims[key] === "string" && (claims[key] as string).trim() ? (claims[key] as string).trim() : undefined);
  const email = str("email");
  const preferred = str("preferred_username");
  const username = [preferred, email, String(claims.sub)].find((name) => name && !RESERVED_USERNAMES.has(name.toLowerCase()))!;
  return { username, name: str("name") ?? username, email, role: start.role, organization: start.organization, organizations };
}
