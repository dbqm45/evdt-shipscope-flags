import { readFileSync } from "node:fs";
import { CONTRACT_PATTERNS, SUITE_APPS_CACHE_MS, SUITE_APPS_FAILURE_MS, SuiteApps, parseApplications, type SuiteAppsConfig } from "./suite-apps.js";

// The suite's app switcher (di-contract 0.38.0): the applications list from the identity service, against a fake one
// (discovery, a client_credentials token endpoint, GET /api/suite/applications). The rules are compared with the pinned
// copy of the contract's schema in test/fixtures/di-contract-0.38.0 (from tag contract-v0.38.0 of dbqm45/di-contract).

const contract = (name: string) => JSON.parse(readFileSync(new URL(`../../test/fixtures/di-contract-0.38.0/${name}`, import.meta.url), "utf8"));
const SCHEMA = contract("applications.schema.json");
const EXAMPLE = contract("applications.json");

const ISSUER = "https://id.example.com/realms/suite";
const CFG: SuiteAppsConfig = {
  issuer: ISSUER,
  clientId: "di-release-control",
  clientSecret: "dummy-suite-secret",
  allowHttp: false,
  organization: "ck-global",
};
const SUB = "f1d2c3b4-0000-4000-8000-0000000000b1";
const list = (organization = "ck-global", applications = EXAMPLE.applications) => ({ organization, generated_at: "2026-12-11T10:00:00Z", applications });

function fakeIdentity() {
  const state = {
    tokens: 0,
    lists: [] as { query: Record<string, string>; authorization: string }[],
    forms: [] as URLSearchParams[],
    metaIssuer: ISSUER,
    tokenEndpoint: `${ISSUER}/protocol/openid-connect/token`,
    answer: (): { status: number; body: unknown } => ({ status: 200, body: list() }),
  };
  const reply = (body: unknown, status = 200) =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const http = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname === "/realms/suite/.well-known/openid-configuration") return reply({ issuer: state.metaIssuer, token_endpoint: state.tokenEndpoint });
    if (url.pathname === "/realms/suite/protocol/openid-connect/token") {
      state.tokens += 1;
      state.forms.push(new URLSearchParams(init?.body as string));
      return reply({ access_token: `token-${state.tokens}`, expires_in: 300 });
    }
    if (url.pathname === "/api/suite/applications") {
      state.lists.push({ query: Object.fromEntries(url.searchParams), authorization: (init!.headers as Record<string, string>).authorization });
      const { status, body } = state.answer();
      return reply(body, status);
    }
    return reply({ error: "not found" }, 404);
  }) as typeof fetch;
  return { state, http };
}

const clock = () => {
  let t = Date.parse("2026-12-11T10:00:00Z");
  return { now: () => t, advance: (ms: number) => (t += ms) };
};

describe("the suite applications list (src/auth/suite-apps.ts)", () => {
  it("SA-01: follows the pinned schema: its patterns, the example, and every broken rule refused", () => {
    const app = SCHEMA.$defs.application.properties;
    expect(new RegExp(SCHEMA.properties.organization.pattern).source).toBe(CONTRACT_PATTERNS.organization.source);
    expect(new RegExp(SCHEMA.properties.generated_at.pattern).source).toBe(CONTRACT_PATTERNS.generated_at.source);
    expect(new RegExp(app.app.pattern).source).toBe(CONTRACT_PATTERNS.app.source);
    expect(new RegExp(app.url.pattern).source).toBe(CONTRACT_PATTERNS.url.source);
    expect([SCHEMA.properties.applications.maxItems, app.name.maxLength, app.url.maxLength]).toEqual([30, 60, 300]);
    expect(parseApplications(EXAMPLE)).toEqual({ organization: "ck-global", applications: EXAMPLE.applications });
    expect(EXAMPLE.applications.some((a: { url: unknown }) => a.url === null)).toBe(true);
    const first = EXAMPLE.applications[0];
    const broken = [
      { ...EXAMPLE, extra: 1 },
      list("ck-global", [{ ...first, email: "x@example.com" }]),
      list("ck-global", [{ ...first, url: 7 }]),
      list("ck-global", [{ ...first, url: "http://evil.example.com" }]),
      list("ck-global", [{ ...first, url: "https://user@evil.example.com" }]),
      list("ck-global", [{ ...first, app: "Bad App" }]),
      list("ck-global", [{ ...first, name: "" }]),
      list("ck-global", [{ ...first, access: "yes" }]),
      list("Not An Alias!"),
      { ...list(), generated_at: "2026-12-11" },
      list(
        "ck-global",
        Array.from({ length: 31 }, () => first),
      ),
    ];
    for (const b of broken) expect(() => parseApplications(b), JSON.stringify(b).slice(0, 120)).toThrow(/contract|at most 30/);
  });

  it("SA-02: a client_credentials token, then the issuer origin's /api/suite/applications for OIDC_ORGANIZATION and the person", async () => {
    const fake = fakeIdentity();
    const apps = new SuiteApps(CFG, { fetch: fake.http });
    expect(apps.applicationsUrl).toBe("https://id.example.com/api/suite/applications");
    expect(await apps.forPerson(SUB)).toEqual({ organization: "ck-global", applications: EXAMPLE.applications });
    expect(fake.state.lists).toEqual([{ query: { organization: "ck-global", sub: SUB }, authorization: "Bearer token-1" }]);
    const form = fake.state.forms[0];
    expect([form.get("grant_type"), form.get("client_id"), form.get("client_secret")]).toEqual([
      "client_credentials",
      "di-release-control",
      "dummy-suite-secret",
    ]);
  });

  it("SA-03: the list is kept five minutes, the token until shortly before it expires", async () => {
    const fake = fakeIdentity();
    const c = clock();
    const apps = new SuiteApps(CFG, { fetch: fake.http, now: c.now });
    await apps.forPerson(SUB);
    await apps.forPerson(SUB);
    expect(fake.state.lists).toHaveLength(1);
    c.advance(SUITE_APPS_CACHE_MS + 1);
    await apps.forPerson(SUB);
    expect(fake.state.lists).toHaveLength(2);
    expect(fake.state.tokens).toBe(2);
  });

  it("SA-04: nothing without an organization, over plain http, for a bad person, a non-member, or an answer outside the contract; logs carry no secret", async () => {
    const fake = fakeIdentity();
    for (const config of [
      { ...CFG, organization: undefined },
      { ...CFG, issuer: "http://id.example.com/realms/suite" },
    ]) {
      const off = new SuiteApps(config, { fetch: fake.http });
      expect(off.applicationsUrl).toBeNull();
      expect(await off.forPerson(SUB)).toBeNull();
    }
    expect(new SuiteApps({ ...CFG, issuer: "http://localhost:8180/realms/suite", allowHttp: true }).applicationsUrl).toBe(
      "http://localhost:8180/api/suite/applications",
    );
    const logs: string[] = [];
    const apps = new SuiteApps(CFG, { fetch: fake.http, log: (reason) => logs.push(reason) });
    expect(await apps.forPerson("ada")).toBeNull();
    expect(fake.state.lists).toHaveLength(0);
    fake.state.answer = () => ({ status: 404, body: { error: "not found" } });
    expect(await apps.forPerson(SUB)).toBeNull();
    expect(logs).toEqual([]);
    const cases: [{ status: number; body: unknown }, RegExp][] = [
      [{ status: 200, body: list("ck-global", [{ ...EXAMPLE.applications[0], email: "x@example.com" }]) }, /other fields than the contract/],
      [{ status: 200, body: list("acme") }, /another organization/],
      [{ status: 500, body: {} }, /HTTP 500/],
      [{ status: 200, body: "not json" }, /other than JSON/],
    ];
    for (const [answer, why] of cases) {
      fake.state.answer = () => answer;
      expect(await new SuiteApps(CFG, { fetch: fake.http, log: (reason) => logs.push(reason) }).forPerson(SUB)).toBeNull();
      expect(logs.at(-1)).toMatch(why);
    }
    const all = logs.join("\n");
    for (const secret of ["token-", "dummy-suite-secret", "x@example.com", SUB]) expect(all).not.toContain(secret);
  });

  it("SA-05: a failure is remembered a minute; a refused token is replaced once; another issuer or token host gets no secret", async () => {
    const c = clock();
    const fake = fakeIdentity();
    const apps = new SuiteApps(CFG, { fetch: fake.http, now: c.now });
    fake.state.answer = () => ({ status: 503, body: {} });
    expect(await apps.forPerson(SUB)).toBeNull();
    fake.state.answer = () => ({ status: 200, body: list() });
    expect(await apps.forPerson(SUB)).toBeNull();
    c.advance(SUITE_APPS_FAILURE_MS + 1);
    expect(await apps.forPerson(SUB)).not.toBeNull();

    let first = true;
    const again = fakeIdentity();
    again.state.answer = () => (first ? ((first = false), { status: 401, body: {} }) : { status: 200, body: list() });
    expect((await new SuiteApps(CFG, { fetch: again.http }).forPerson(SUB))?.organization).toBe("ck-global");
    expect(again.state.tokens).toBe(2);

    const down = new SuiteApps(CFG, {
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
    });
    expect(await down.forPerson(SUB)).toBeNull();
    const otherIssuer = fakeIdentity();
    otherIssuer.state.metaIssuer = "https://evil.example.com/realms/suite";
    expect(await new SuiteApps(CFG, { fetch: otherIssuer.http }).forPerson(SUB)).toBeNull();
    expect(otherIssuer.state.tokens).toBe(0);
    const otherHost = fakeIdentity();
    otherHost.state.tokenEndpoint = "https://evil.example.com/realms/suite/protocol/openid-connect/token";
    expect(await new SuiteApps(CFG, { fetch: otherHost.http }).forPerson(SUB)).toBeNull();
    expect(otherHost.state.forms).toHaveLength(0);
  });
});
