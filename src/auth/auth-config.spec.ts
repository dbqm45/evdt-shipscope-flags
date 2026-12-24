import { authConfig, authWarnings, membershipsFromClaims, withOrganizationScope, refusalFromClaims, roleFromClaims, userFromClaims } from "./auth-config.js";
import { cookie, cookieNames, readCookie } from "./sessions.js";

const env = {
  APP_URL: "https://flags.example.com/",
  OIDC_ISSUER: "https://login.example.com/realms/eng",
  OIDC_CLIENT_ID: "shipscope-flags",
  OIDC_CLIENT_SECRET: "s3cret",
};

describe("authConfig", () => {
  it("reads the settings with their defaults", () => {
    expect(authConfig(env)).toMatchObject({
      issuer: "https://login.example.com/realms/eng",
      scopes: "openid profile email",
      rolesClaim: "roles",
      adminRoles: ["shipscope-admin"],
      editorRoles: ["shipscope-editor"],
      viewerRoles: [],
      sessionTtlMs: 12 * 60 * 60 * 1000,
    });
    expect(authConfig(env).appUrl.href).toBe("https://flags.example.com/");
    expect(authConfig({ ...env, OIDC_ADMIN_ROLES: " ops , sre ", SESSION_TTL_HOURS: "8" })).toMatchObject({
      adminRoles: ["ops", "sre"],
      sessionTtlMs: 8 * 3_600_000,
    });
  });

  it("stops the API on a missing or unsafe setting", () => {
    expect(() => authConfig({ ...env, OIDC_CLIENT_SECRET: "", APP_URL: undefined })).toThrow("set APP_URL, OIDC_CLIENT_SECRET");
    expect(() => authConfig({ ...env, OIDC_ISSUER: "login.example.com" })).toThrow(/OIDC_ISSUER must be an http\(s\) URL/);
    expect(() => authConfig({ ...env, OIDC_ISSUER: "http://localhost:8180/realms/shipscope" })).toThrow(/OIDC_ALLOW_HTTP/);
    expect(authConfig({ ...env, OIDC_ISSUER: "http://localhost:8180/realms/shipscope", OIDC_ALLOW_HTTP: "true" }).allowHttp).toBe(true);
    expect(() => authConfig({ ...env, SESSION_TTL_HOURS: "forever" })).toThrow(/SESSION_TTL_HOURS/);
    expect(() => authConfig({ ...env, OIDC_ORGANIZATION: "Acme Corp" })).toThrow(/OIDC_ORGANIZATION must be an organization alias/);
  });
});

describe("authWarnings", () => {
  it("warns about open viewer access and http to the provider behind an https dashboard", () => {
    expect(authWarnings(authConfig(env))).toEqual([expect.stringMatching(/OIDC_VIEWER_ROLES is empty/)]);
    expect(authWarnings(authConfig({ ...env, OIDC_VIEWER_ROLES: "staff" }))).toEqual([]);
    const httpProvider = authConfig({ ...env, OIDC_VIEWER_ROLES: "staff", OIDC_ISSUER: "http://idp.local/realms/x", OIDC_ALLOW_HTTP: "true" });
    expect(authWarnings(httpProvider)).toEqual([expect.stringMatching(/OIDC_ALLOW_HTTP=true while APP_URL is https/)]);
  });
});

describe("roles from the provider's claims", () => {
  const settings = { rolesClaim: "realm_access.roles", adminRoles: ["shipscope-admin"], editorRoles: ["shipscope-editor"], viewerRoles: [] };

  it("takes the highest role found under the configured claim, else viewer", () => {
    expect(roleFromClaims({ realm_access: { roles: ["shipscope-editor", "shipscope-admin"] } }, settings)).toBe("admin");
    expect(roleFromClaims({ realm_access: { roles: ["shipscope-editor"] } }, settings)).toBe("editor");
    expect(roleFromClaims({ realm_access: { roles: ["offline_access"] } }, settings)).toBe("viewer");
    expect(roleFromClaims({}, settings)).toBe("viewer");
    expect(roleFromClaims({ groups: "shipscope-admin" }, { ...settings, rolesClaim: "groups" })).toBe("admin");
  });

  it("keeps out users with no listed role when viewer roles are set", () => {
    const strict = { ...settings, viewerRoles: ["shipscope-viewer"] };
    expect(roleFromClaims({ realm_access: { roles: ["offline_access"] } }, strict)).toBeNull();
    expect(roleFromClaims({ realm_access: { roles: ["shipscope-viewer"] } }, strict)).toBe("viewer");
    expect(userFromClaims({ sub: "u-1" }, strict)).toBeNull();
  });

  it("names the user by preferred_username, else email, else the subject", () => {
    expect(userFromClaims({ sub: "u-1", preferred_username: "m.chen", name: "Mei Chen", email: "m@x.io" }, settings)).toEqual({
      username: "m.chen",
      name: "Mei Chen",
      email: "m@x.io",
      role: "viewer",
      // A provider without organizations: everyone works in the default one.
      organization: "default",
      organizations: [{ organization: "default", role: "viewer" }],
    });
    expect(userFromClaims({ sub: "u-1", email: "m@x.io" }, settings)).toMatchObject({ username: "m@x.io", name: "m@x.io" });
    expect(userFromClaims({ sub: "u-1" }, settings)).toMatchObject({ username: "u-1", name: "u-1", email: undefined, role: "viewer" });
    // A user cannot pose as the system in the audit log.
    expect(userFromClaims({ sub: "u-2", preferred_username: "Break-Glass", email: "bg@x.io" }, settings)).toMatchObject({ username: "bg@x.io" });
    expect(userFromClaims({ sub: "u-3", preferred_username: "shipscope" }, settings)).toMatchObject({ username: "u-3" });
  });
});

describe("the Delivery Intelligence Suite identity service", () => {
  // Claims as the suite realm (dbqm45/di-identity, Keycloak 26.7, organization groups with roles) puts them in the ID
  // token of di-release-control: the roles per organization, none in the plain resource_access.
  const suiteEnv = {
    OIDC_CLIENT_ID: "di-release-control",
    OIDC_ROLES_CLAIM: "resource_access.di-release-control.roles",
    OIDC_ADMIN_ROLES: "admin",
    OIDC_EDITOR_ROLES: "editor",
    OIDC_VIEWER_ROLES: "viewer",
  };
  const suite = authConfig({ ...env, ...suiteEnv, OIDC_ORGANIZATION: "acme" });
  const orgRoles = (roles: unknown) => ({ resource_access: { "di-release-control": { roles }, "di-release": { roles: ["admin"] } }, groups: [] });
  const claims = (organization: unknown, plainRoles: string[] = []) => ({
    sub: "7badb004-5f2f-4791-838f-9ee86d26839d",
    preferred_username: "ola@acme.com",
    name: "Ola Nowak",
    organization,
    resource_access: { account: { roles: ["view-profile"] }, "di-release-control": { roles: plainRoles } },
  });
  const inAcme = (roles: unknown) => claims({ acme: orgRoles(roles) });

  it("reads the organization setting, with the suite's claim name by default", () => {
    expect(suite).toMatchObject({ organization: "acme", organizationClaim: "organization" });
    expect(authConfig(env).organization).toBeUndefined();
    expect(authConfig({ ...env, OIDC_ORGANIZATION: "acme", OIDC_ORGANIZATION_CLAIM: "orgs" }).organizationClaim).toBe("orgs");
  });

  it("takes the role of this application only, not of other suite applications", () => {
    expect(roleFromClaims(inAcme(["editor"]), suite)).toBe("editor");
    expect(roleFromClaims(inAcme(["viewer", "admin"]), suite)).toBe("admin");
    expect(roleFromClaims(inAcme([]), suite)).toBeNull();
  });

  it("never gives a role in one organization for the roles of another", () => {
    expect(roleFromClaims(claims({ globex: orgRoles(["admin"]) }), suite)).toBeNull();
    expect(roleFromClaims(claims(["globex"], ["admin"]), suite)).toBeNull();
    expect(roleFromClaims(claims(null, ["admin"]), suite)).toBeNull();
    expect(userFromClaims(inAcme(["admin"]), suite)).toMatchObject({ username: "ola@acme.com", name: "Ola Nowak", role: "admin" });
  });

  it("says why a person may not sign in: in no organization, or without a role in any", () => {
    expect(refusalFromClaims(claims({ globex: orgRoles(["admin"]) }), suite)).toBeNull();
    expect(refusalFromClaims(claims(null, ["admin"]), suite)).toBe("not-member");
    expect(refusalFromClaims(claims({ "Not An Alias": orgRoles(["admin"]) }), suite)).toBe("not-member");
    expect(refusalFromClaims(inAcme([]), suite)).toBe("no-role");
    expect(refusalFromClaims(claims(["globex"]), suite)).toBe("no-role");
    expect(refusalFromClaims(inAcme(["viewer"]), suite)).toBeNull();
    expect(refusalFromClaims({ sub: "u-1" }, authConfig({ ...env, OIDC_VIEWER_ROLES: "shipscope-viewer" }))).toBe("no-role");
  });

  it("signs in a person from the ID token a real suite realm issues", () => {
    // The shape Keycloak 26.7.5 gives with the realm from dbqm45/di-identity's configure and the scope
    // "openid profile organization:*" (dbqm45/di-identity docs/plan-role-per-organizacja.md); identifiers replaced.
    // No email: the suite gives it only to applications that need it (DI3).
    const idToken = {
      iss: "http://localhost:8180/realms/suite",
      aud: "di-release-control",
      sub: "03d86161-d887-4a18-9cfd-25edc994232f",
      typ: "ID",
      azp: "di-release-control",
      acr: "1",
      resource_access: { account: { roles: ["manage-account", "manage-account-links", "view-profile"] } },
      organization: { acme: { resource_access: { "di-release-control": { roles: ["editor"] } }, groups: ["/di-release-control/editor"] } },
      name: "Ola Test",
      preferred_username: "ola.test",
      given_name: "Ola",
      family_name: "Test",
    };
    expect(userFromClaims(idToken, suite)).toEqual({
      username: "ola.test",
      name: "Ola Test",
      email: undefined,
      role: "editor",
      organization: "acme",
      organizations: [{ organization: "acme", role: "editor" }],
    });
    expect(refusalFromClaims({ ...idToken, organization: undefined }, suite)).toBe("not-member");
  });

  it("asks for organization:* when an organization is set, and only then", () => {
    expect(suite.scopes).toBe("openid profile email organization:*");
    expect(authConfig({ ...env, OIDC_ORGANIZATION: "acme", OIDC_SCOPES: "openid profile" }).scopes).toBe("openid profile organization:*");
    expect(authConfig(env).scopes).toBe("openid profile email");
    expect(authConfig({ ...env, OIDC_SCOPES: "openid profile" }).scopes).toBe("openid profile");
    // Never together with an organization scope already asked for: organization:<alias> with organization:* is invalid_scope.
    expect(withOrganizationScope("openid  organization:acme")).toBe("openid organization:acme");
    expect(withOrganizationScope("openid organization:*")).toBe("openid organization:*");
  });

  describe("roles only per organization", () => {
    it("never takes the roles another organization gives", () => {
      const onlyGlobex = claims({ acme: { groups: [] }, globex: orgRoles(["admin"]) });
      expect(roleFromClaims(onlyGlobex, suite)).toBeNull();
      // Admin in globex only: works there, and acme, where the person has no role, is not offered.
      expect(userFromClaims(onlyGlobex, suite)).toMatchObject({
        role: "admin",
        organization: "globex",
        organizations: [{ organization: "globex", role: "admin" }],
      });
    });

    it("gives a person admin in acme and viewer in globex the role of the configured organization", () => {
      const both = claims({ acme: orgRoles(["admin"]), globex: orgRoles(["viewer"]) });
      expect(userFromClaims(both, authConfig({ ...env, ...suiteEnv, OIDC_ORGANIZATION: "globex" }))).toMatchObject({ role: "viewer" });
      expect(userFromClaims(both, suite)).toMatchObject({ username: "ola@acme.com", role: "admin" });
    });

    it("never reads the plain roles claim when an organization is configured", () => {
      // An admin in the plain claim only: no role, whatever the organization claim's shape.
      expect(refusalFromClaims(claims(["acme"], ["admin"]), suite)).toBe("no-role");
      expect(refusalFromClaims(claims({ acme: { groups: [] } }, ["admin"]), suite)).toBe("no-role");
      expect(refusalFromClaims(claims({ acme: orgRoles([]) }, ["admin"]), suite)).toBe("no-role");
      expect(roleFromClaims(claims({ acme: orgRoles(["viewer"]) }, ["admin"]), suite)).toBe("viewer");
      // A list of aliases still counts for membership, but gives no roles.
      expect(refusalFromClaims(claims(["globex", "acme"], ["editor"]), suite)).toBe("no-role");
    });

    it("checks the shapes of the nested roles", () => {
      expect(roleFromClaims(claims({ acme: orgRoles("admin-ish") }, ["editor"]), suite)).toBeNull();
      expect(roleFromClaims(claims({ acme: "admin" }, ["editor"]), suite)).toBeNull();
      expect(roleFromClaims(inAcme([1, "viewer", null]), suite)).toBe("viewer");
      // Keys every object has are not memberships.
      expect(refusalFromClaims(claims({}), authConfig({ ...env, OIDC_ORGANIZATION: "constructor" }))).toBe("not-member");
    });

    it("lists every organization with a role, sorted, and starts in the default one when the person has a role there", () => {
      const three = claims({ globex: orgRoles(["viewer"]), acme: orgRoles(["admin"]), initech: orgRoles([]), umbrella: orgRoles(["editor"]) });
      const memberships = [
        { organization: "acme", role: "admin" },
        { organization: "globex", role: "viewer" },
        { organization: "umbrella", role: "editor" },
      ];
      expect(membershipsFromClaims(three, suite)).toEqual(memberships);
      expect(roleFromClaims(three, suite, "umbrella")).toBe("editor");
      expect(roleFromClaims(three, suite, "initech")).toBeNull();
      expect(userFromClaims(three, authConfig({ ...env, ...suiteEnv, OIDC_ORGANIZATION: "umbrella" }))).toMatchObject({
        role: "editor",
        organization: "umbrella",
        organizations: memberships,
      });
      // Not in the default organization (di): the first of theirs.
      expect(userFromClaims(three, authConfig({ ...env, ...suiteEnv, OIDC_ORGANIZATION: "di" }))).toMatchObject({ role: "admin", organization: "acme" });
    });

    it("leaves out names that are not organization aliases", () => {
      const odd = claims({ acme: orgRoles(["viewer"]), "../globex": orgRoles(["admin"]), "": orgRoles(["admin"]), ACME: orgRoles(["admin"]) });
      expect(membershipsFromClaims(odd, suite)).toEqual([{ organization: "acme", role: "viewer" }]);
    });

    it("keeps reading the plain roles claim for a provider without an organization", () => {
      const generic = authConfig({ ...env, ...suiteEnv });
      expect(roleFromClaims(claims(undefined, ["editor"]), generic)).toBe("editor");
      expect(roleFromClaims(claims({ acme: orgRoles(["admin"]) }, ["viewer"]), generic)).toBe("viewer");
      expect(refusalFromClaims(claims(undefined, []), generic)).toBe("no-role");
    });
  });
});

describe("cookies", () => {
  it("reads one cookie and writes an HttpOnly, SameSite=Lax one, Secure on https", () => {
    expect(readCookie("a=1; ssf_session=abc%3D; b=2", "ssf_session")).toBe("abc=");
    expect(readCookie(undefined, "ssf_session")).toBeUndefined();
    expect(readCookie("ssf_session=%E0%A4%A", "ssf_session")).toBeUndefined();
    expect(cookie("__Host-ssf_session", "t", { maxAgeSeconds: 60, secure: true })).toBe(
      "__Host-ssf_session=t; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure",
    );
  });

  it("uses __Host- names on https, which a sibling subdomain cannot set", () => {
    expect(cookieNames(true)).toEqual({ session: "__Host-ssf_session", login: "__Host-ssf_login" });
    expect(cookieNames(false)).toEqual({ session: "ssf_session", login: "ssf_login" });
  });
});
