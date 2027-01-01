# CLAUDE.md

Guidance for Claude Code and other coding agents working in this repository. It states the rules the code relies on;
the history is in git and `CHANGELOG.md`. Related documents:

- `README.md` (Polish) — what the app does for users: flags, environments, rules, roles.
- `context/foundation/prd.md` — product requirements (FR-001…FR-017), and `implementation-status.md` — where each
  stands (keep it in step when a change moves one); `context/foundation/tech-stack.md` — the intended stack
  (NestJS + PostgreSQL/Prisma + OIDC).
- `docs/TODO.md` (Polish) — known gaps and planned fixes, by priority. Check it before "fixing" something that looks
  wrong: it may be a known, deliberately deferred gap.
- `RELEASING.md` (Polish) — versions, Conventional Commits, the release workflow.

## What this repo is

ShipScope Flags is a feature-flag management pilot: one place that shows and controls flag state per environment
(`test` → `qa` → `prod`) for several services, enforces promotion order and flag dependencies, and warns before a
flag is removed in a way that would silently change a service's behaviour.

Three npm workspaces, one version and one `package-lock.json` (`npm ci` in the root installs all of them):

- **API** — NestJS 12 in `src/` (root `package.json`), served under `/api`. State lives in PostgreSQL
  through Prisma 7 (`prisma/schema.prisma`, `DATABASE_URL`); demo data is loaded only on request (`npm run db:seed`).
  Users sign in through any OpenID Connect provider (`src/auth/`, settings `APP_URL` and `OIDC_*`): the API runs the
  code flow with PKCE and keeps a server-side session (`Session` table, HttpOnly cookie `ssf_session`); the role
  (viewer/editor/admin) comes from the provider's claims at sign-in. Break-glass access for a provider outage
  (`src/auth/break-glass.ts`, `BREAK_GLASS_PASSWORD_HASH` from `npm run break-glass:new`): a one-hour Admin session,
  every use and failed attempt logged and posted to the webhook.
- **Dashboard** — React 19 + Vite 8 + Tailwind 4 in `frontend/` (own `package.json`). `frontend/src/api/client.ts`
  calls the API; only when the API cannot be reached (network error, timeout, 502/503/504) does the dashboard switch to
  the demo data from `@shipscope/shared/seed` (demo mode, with a banner, no sign-in, role picked in the top bar). It
  asks `GET /api/me` who is signed in and shows the sign-in page on a 401. An error answer (409 from the rules, 400,
  500) is shown to the user, never treated as success. With the API every change (toggles, create, details, service
  bindings, retire, settings) waits for the server and shows what it stored; in demo mode changes stay in the browser.
- **Shared package** — `@shipscope/shared` in `packages/shared/`: the domain types (`types`), the business rules
  (`rules`) and the demo data (`seed`). The dashboard uses its TypeScript sources (export condition `source`, set in
  `frontend/vite.config.ts` and `tsconfig.app.json`); the API and Node use the compiled `packages/shared/dist`, built
  by `postinstall` and before `build`, `lint`, `typecheck` and the tests (`npm run build:shared`).

## Run it locally

- Sign-in: `docker compose up -d keycloak` (test provider on `http://localhost:8180`, realm from
  `docker/keycloak/shipscope-realm.json`; users `a.kowalska`/`m.chen`/`j.novak` = admin/editor/viewer, password
  `shipscope`); `.env.example` points the API at it. Or the suite's identity service instead (`dbqm45/di-identity`,
  realm `suite`, also on port 8180, so do not start both): the settings are in `.env.example`; a person signs in to
  every organization where they have a role of the client `di-release-control`
  (`organization.<alias>.resource_access.di-release-control.roles`; in none: `?login_error=not-member` or `no-role`),
  starting in `OIDC_ORGANIZATION` (the default organization) when one of them, and switches in the top bar
  (`POST /api/session/organization`). Keycloak asks for the username first and the password on a second page.
- Database: `docker compose up -d db` (PostgreSQL on `127.0.0.1:5432`, plus the test database), then
  `npm run db:deploy` (migrations) and, after `npm run build`, `npm run db:seed` (demo data into an empty database).
- Install: `npm ci` in the repository root, once for all workspaces (never in `frontend/`).
- API: `npm run start:dev` → `http://localhost:3000/api`. It runs on the shared package's `dist`: when changing
  `packages/shared` meanwhile, keep `npm run dev -w @shipscope/shared` (tsc in watch mode) running too.
- Dashboard: `npm run dev -w frontend` → `http://localhost:5173`; Vite proxies `/api` to port 3000.
- Environment: copy `.env.example` to `.env` (the start scripts load it with `node --env-file-if-exists`) and
  `frontend/.env.example` to `frontend/.env`. Never commit a real `.env`.
- Whole stack in Docker: `docker compose up --build -d` → dashboard on `http://localhost:8080` (nginx serves the
  build and proxies `/api` to the API container), PostgreSQL on `127.0.0.1:5432`. A one-shot `migrate` service applies the
  migrations and loads the demo data into an empty database (`SEED_DEMO_DATA`). `docker compose down -v` also deletes
  the database volume.
- Node: see `engines` in both `package.json` files (backend `^22.22.3 || ^24.15.0 || >=26.0.0`).

## Layout

| Path                                                | What                                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `src/main.ts`, `src/app.module.ts`, `src/app.setup.ts` | Nest bootstrap; global prefix `api`, `helmet`, `trust proxy` (`TRUST_PROXY`); `app.setup.ts` is shared with the e2e tests |
| `src/auth/`                                         | sign-in: `auth-config.ts` (settings, roles from claims), `oidc.ts` (openid-client), `sessions.ts` (sessions, cookies), `auth.guard.ts` (global guard, `@Public()`, `@RequireRole()`, `@Actor()`), `auth.controller.ts` (`/auth/login`, `/auth/callback`, `/auth/logout`, `/auth/options`, `/auth/break-glass`, `/me`, `/session/organization`, `/suite/apps`), `break-glass.ts` (scrypt hash check), `suite-apps.ts` (the suite's app switcher, below) |
| `src/organization.ts`                               | organizations (`docs/plan-wielodostepnosc.md`): `defaultOrganization()` (`OIDC_ORGANIZATION`, else `default`); the transaction scopes for row-level security: `scoped()` (one organization), `acrossOrganizations()` (read only: a credential's service, retention), `forLoading()` (`db:seed`/`db:import`), `enterOrganization()`; `UnownedRows`, which gives rows without one (`""`) to the default organization at start-up; and `deleteOrganization()` (the operator's removal of an organization, below) |
| `src/health/health.controller.ts`                   | `GET /api/health`: 200 when the database answers, else 503 (Docker healthcheck)              |
| `src/rate-limit.ts`                                 | rate limits per client address and route (`@nestjs/throttler`, `RATE_LIMIT_PER_MINUTE`, `RATE_LIMIT_SDK_PER_MINUTE`); `@SdkRoute()` marks the consumer route; `@StrictLimit()` a fixed limit that applies even when the general one is off (break-glass) |
| `src/flags/*.controller.ts`                        | routes: `flags` (create/update/retire, `/:key/environments/:env`, `/:key/services/:id`), `services` (register, `/:id/credential`), `audit-log` (pages with a `before` cursor and filters), `settings` (`/settings/notifications`, `/settings/rules`), `sdk` (the consumer route `GET /v1/sdk/flags`, also at `/sdk/flags`) |
| `src/flags/flags.input.ts`                          | validation of management request bodies (400 with a readable reason, unknown fields rejected) |
| `src/flags/audit-retention.ts`                      | deletes audit entries older than `AUDIT_RETENTION_DAYS` (default 730, 0 = keep) once a day, noting it in the log |
| `src/flags/webhook.ts`                              | webhook URL checks against SSRF (https, no private/local addresses, `NOTIFY_WEBHOOK_HOSTS`) and masking |
| `src/flags/sdk-auth.ts`                             | who calls the consumer route: a service by its credential (only a SHA-256 digest is stored), or the deprecated shared `SDK_TOKEN` (constant-time) |
| `src/flags/flags.service.ts`                        | reads and changes state in PostgreSQL, rule checks, audit entries, webhook notifications     |
| `src/flags/flag-mapper.ts`                          | database rows ↔ the API shapes from `shared/types.ts`                                        |
| `prisma/schema.prisma`, `prisma/migrations/`        | database schema and its migrations; `prisma.config.ts` configures the CLI                    |
| `src/prisma/prisma.service.ts`                      | `PrismaService` (global Nest module); the client is generated into `src/generated/` (gitignored) |
| `src/db/load-state.ts`                              | loads demo data or an old `data/state.json` into an empty database (`db:seed`, `db:import`)  |
| `src/db/delete-organization.ts`                     | the suite operator's removal of an organization (step 3 of dbqm45/pdi `docs/plan-usuwanie-organizacji.md`): `node dist/db/delete-organization.js <alias> --dry-run \| --confirm <alias>` in the API's container, after DI Identity's `org freeze`; its flags, services, audit log, settings and sessions, and the organization taken off other sessions' `organizations`; refuses `OIDC_ORGANIZATION`, prints counts only (`test/organization-removal.e2e-spec.ts`) |
| `packages/shared/src/types.ts`                      | domain types used by the API and the dashboard (`@shipscope/shared/types`)                   |
| `packages/shared/src/rules.ts`                      | the business rules (promotion and disabling order, dependencies, stale detection, build-time checks, retirement, drift from per-environment check-ins, attention ranking) (`@shipscope/shared/rules`) |
| `packages/shared/src/seed.ts`                       | demo data: the dashboard's demo mode and `npm run db:seed` (`@shipscope/shared/seed`)        |
| `frontend/src/types.ts`, `lib/businessLogic.ts`, `data/mock.ts` | re-exports of the shared package, so dashboard code and tests import as before  |
| `frontend/src/state/`                               | client state (React context): `store.tsx` (`StoreProvider`: state and loading), `useStore.ts` (the store's shape), the actions in `serverActions.ts` (through the API) and `demoActions.ts` (demo mode, in the browser), and `guardActions.ts` (role and input checks for both) |
| `sdk/`                                              | reference client for services (`client.ts`, no dependencies, run by Node as plain TypeScript); `node:test` tests (`npm run test:sdk`), its own `tsconfig.json` |
| `scripts/`                                          | tooling only: release scripts, `break-glass.mjs` (new break-glass password and hash), `sync-design.mjs` (the pinned look below), and their `node:test` tests |
| `.github/workflows/`                                | `ci.yml` (PRs, and verify step of releases), `release.yml` (every push to `main`)            |
| `Dockerfile`, `docker-compose.yml`, `docker/`       | images `api` (Nest, prod deps only, user `node`), `migrate` and `web` (nginx, security headers incl. a strict CSP in `docker/security-headers.conf`); compose adds PostgreSQL; CI builds and smoke-tests them |

## The suite's app switcher

The menu DI Decision, DI Release and DI Definition have (di-contract 0.38.0, `applications.schema.json`), in the top
bar for a person signed in through the suite's identity service (`OIDC_ORGANIZATION` set). The callback keeps the ID
token's `sub` in `Session.subject` (never in `/api/me`); `GET /api/suite/apps` (`AuthController.suiteAppsOf`) gives
`{ organization, current, apps }` for the session's organization, or `{ apps: null }` without `OIDC_ORGANIZATION`, for
break-glass, an older session, a non-member or a failure. `src/auth/suite-apps.ts` (`SuiteApps`) asks `<issuer origin>/api/suite/applications` with a
client_credentials token of `OIDC_CLIENT_ID` (role `di-identity:applications-reader`, set in di-identity's realm),
checks the answer against the contract (`CONTRACT_PATTERNS`, compared with the pinned schema in
`test/fixtures/di-contract-0.38.0/` by `suite-apps.spec.ts`), keeps it 5 minutes (a failure 1 minute), never throws and
logs no token or value. The dashboard (`frontend/src/components/layout/SuiteSwitcher.tsx`, rules in `lib/suiteApps.ts`)
draws it from `frontend/src/design/`, a pinned copy of di-contract `design/` (`scripts/design-pin.json`,
`node scripts/sync-design.mjs sync|check`; CI runs `check`; never edited here, not formatted by Prettier), whose
classes `src/index.css` imports for the whole dashboard (below).

## The suite's look

The dashboard has the suite's look (F1 of the suite redesign, pdi `docs/plan-redesign-suity.md` §6.4), light only:
`frontend/src/index.css` imports the pinned `design/tokens.css` outside the layers (so `--font-sans`, `--font-mono`
and `--radius-sm/md/lg/xl` are the suite's: `rounded-sm` 8px, `rounded-md` 12px) and `design/components.css` in
Tailwind's `components` layer, below the utilities, and serves Inter from `design/fonts/` (bundled by Vite, so the CSP's
`font-src 'self'` holds). Its `@theme` switches Tailwind's palette off (`--color-*: initial`) and names only tokens:
surfaces `canvas`/`frame`/`card`/`hover`/`nav-active`, lines `line`/`line-soft`, text `ink`/`ink-2`/`muted`, `violet*`
(selection, focus) and the states `ok`/`progress`/`waiting`/`problem`/`neutral`, each with `-bg`/`-line`/`-dot`. A
colour is a class of those (`bg-card`, `text-muted`, `border-problem-line`), never a value written out; the primary
button is `bg-ink text-card`. `frontend/src/lib/look.test.ts` checks it (no hex in `index.css`, every theme colour a
token, none of the old `ink-*`/`mist-*`/`signal-*`/`accent` names, no theme switch).

The shell (F2) is the suite's `dis-shell`: `frontend/src/components/layout/AppShell.tsx` draws the sidebar (the mark,
the pages of `NAV_ITEMS` in `layout/nav.ts` as `dis-snav`, the Flags count of flags to review, the signed-in person with
Sign out, their role and organization) and the top bar (crumbs from the session's organization, the demo role picker,
`OrganizationSwitcher` and the app switcher); the tab title is "DI Release Control — <page>". The organization switcher
shows only with two or more organizations (`lib/organizations.ts` `organizationOptions()`, never in demo mode or for
break-glass); the store's `switchOrganization()` calls `POST /api/session/organization` and hands the new user to
`App.tsx`, which keys `StoreProvider` by organization, so data, role and app switcher load again there. States are
`StatusPill` (`components/common/StatusPill.tsx`: `dis-pill` with the suite's state icon, shapes in
`suiteIconShapes.ts`, compared with `design/icons/` by `StatusPill.test.tsx`) and kinds are `Tag`; buttons and fields
are `dis-btn`/`dis-input`, tabs and toggle groups `dis-tab`. The mono font (`text-shell`) is only for identifiers: flag
and service keys, tags, tokens.

The Flags screen (F3) follows the canvas: the round New flag button, the counts (`lib/flagsOverview.ts`
`flagsSummary()`), quick filters (service, Release, Feature, To clean up), one `AttentionBanner` (the attention
ranking's top flag, `topAttention()`; drift is `problem`, the rest `waiting`; "Open flag" opens the panel, it never
changes state), the table (`FlagTable`: key as a button, readers, `EnvState` switch shapes that only show, lifecycle,
owner) and three cards (`FlagsOverview`: consumers, past review date, changes today from the store's latest
`RECENT_AUDIT` entries, `+` when they may not be all). `frontend/browser-test/accessibility.test.mjs` (`node:test`,
Playwright and axe-core, `npm run test:browser -w frontend` after the build; CHROMIUM_PATH picks a local binary) serves
`frontend/dist` with the headers of `docker/security-headers.conf` and the API down (demo data), and fails on a
serious or critical axe problem (WCAG 2.0/2.1 A and AA), a resource the policy blocks or a script error, on the sign-in
page, every page, the flag's panel, the New flag dialog and a phone; CI's frontend job runs it.

The pages are the canvas's (F4, `NAV_ITEMS`): Flags `/`, Services `/services`, Rules `/rules`, Audit log `/audit-log`,
Notifications `/notifications`; the old `/settings` leads to `/rules` (`AppRoutes` in `App.tsx`). Rules
(`pages/RulesPage.tsx`) holds the removal threshold (Admins) and, read only, the rules `packages/shared/src/rules.ts`
enforces, in plain words from `lib/rulesCatalog.ts` (`RULES`; `rulesCatalog.test.ts` fails when a `Rule N — name` there
has no entry, so a new or renamed rule needs one). Notifications (`pages/NotificationsPage.tsx`) holds the prod change
webhook (Admins) and lists the flags notified on their own (`notify`), each linking to its panel (`/?flag=<key>`).

## Hard rules

- **Business rules live in one place**, `packages/shared/src/rules.ts`: the dashboard and the API both enforce
  them. Types and demo data live next to them. The package is plain TypeScript for both: inside it, relative
  imports end in `.js` (`./types.js`), and it depends on nothing at runtime. Never put copies of it anywhere else.
- **Backend imports are ESM with `nodenext`**: relative imports end in `.js` (`./flags.service.js`), and so do
  subpath imports of packages without an `exports` map (`supertest/types.js`). The frontend uses bundler resolution
  and imports without extensions.
- **Do not change the consumer contract casually.** `GET /api/v1/sdk/flags?env=…` with a service credential →
  `{ env, flags: { key: bool } }` is what services integrate against (PRD FR-011), documented in `docs/sdk-api.md`
  and `docs/sdk-api.openapi.json` (an e2e test checks real answers against it). Keep both in step; a breaking change needs a new version path and a
  `!` commit (see Commits).
- **Every route needs a signed-in user** (`AuthGuard`, global) unless it is `@Public()`: only health, the consumer
  route and the sign-in routes are. Reading needs any role; a change needs `@RequireRole()` (default Admin) and the
  header `X-Requested-With: shipscope` (CSRF). The author of a change comes from the session (`@Actor()`), never from
  the request body. Keep the dashboard's role checks (`lib/permissions.ts`, the store) in step with the server's.
- **Service credentials are shown once and never stored**: only `hashToken(...)` digests go to the database, and
  `toService` exposes neither. A rotation keeps the previous credential for `CREDENTIAL_GRACE_MS` (24 h).
- **Every row belongs to one organization** (`docs/plan-wielodostepnosc.md`): `Service`, `Flag`, `FlagServiceBinding`,
  `AuditLogEntry` and the settings tables carry `organization`; keys are unique within it, a binding's composite keys
  keep its flag and service in one. Every `FlagsService` method takes the organization (routes: `@Organization()`,
  the session's; the consumer route: the credential's service's) and runs
  its queries through `scoped()`/`locked()`, which also name it to PostgreSQL: row-level security with `FORCE`
  (migration `20261224090000_organization_rls`) shows a transaction only its organization's rows, so a query outside
  those helpers finds nothing. Ids outside the default organization end in `~<organization>` (`rowId()`). The shared
  `SDK_TOKEN`, `NOTIFY_WEBHOOK_URL` and break-glass events belong to the default organization only.
- **The organization comes from the session, never from a request.** At sign-in `membershipsFromClaims()`
  (`auth-config.ts`) reads the person's organizations and the role in each from the signed ID token (with
  `OIDC_ORGANIZATION`: each organization's own entry of the claim, aliases only; without it: the default organization
  and the plain roles claim); the session keeps them (`Session.organization`, `organizations`), and `role` is always
  the role in the current one. `POST /api/session/organization` moves only among them (else 403). Break-glass and
  sessions older than organizations work in the default organization.
- **Every schema change ships with its migration**: edit `prisma/schema.prisma`, run
  `npm run db:migrate -- --name <change>`, commit both; CI fails on a schema without its migration. Keep
  `flag-mapper.ts` in step, so the API keeps returning the shapes in `shared/types.ts`. Never edit an applied
  migration.
- **Flag state changes go through `FlagsService.setEnvironment`**: it takes a transaction-scoped advisory lock per
  organization, so the rules (which read all of its flags) never see a half-applied concurrent change.
- **The server never fetches a user-supplied URL without `checkWebhookUrl`** (`webhook.ts`), right before the request
  and with `redirect: "manual"`; DNS can change between saving and sending. The stored webhook URL is a secret:
  responses carry `maskWebhookUrl(...)` only.
- No new npm dependency without a reason stated in the commit body; runtime dependencies are audited in CI.

## Checks (run before committing)

Root, in this order (CI runs the same):

```bash
npm run format:check   # Prettier over the whole repo (every workspace, configs, workflows)
npm run lint           # oxlint --type-aware on src/, test/, sdk/client.ts and packages/shared/src/
npm run typecheck      # tsc --noEmit on src/ and test/, then on sdk/
npm test               # vitest unit tests (src/**/*.spec.ts), service tests against TEST_DATABASE_URL
npm run test:e2e       # vitest e2e tests (test/**/*.e2e-spec.ts), against TEST_DATABASE_URL
npm run test:scripts   # node:test for scripts/
npm run test:sdk       # node:test for the reference client in sdk/
npm run build
```

Frontend: `npm run lint -w frontend && npm test -w frontend && npm run build -w frontend && npm run test:browser -w frontend` (the build runs `tsc -b`
first, which also type-checks the tests). `npm run format` fixes formatting; `.editorconfig` covers the basics for editors.

## Code style

- TypeScript `strict` in every workspace. Prettier: double quotes, trailing commas, `printWidth` 160 (`.prettierrc`);
  lockfiles and Markdown are not formatted (`.prettierignore`).
- Match the surrounding code: compact one-line guards, small pure functions in `lib/`, comments only where the code
  cannot say why.
- Backend tests use Vitest with globals (`describe`, `it`, `expect`) and `@nestjs/testing`; script tests use
  `node:test` + `node:assert/strict`.
- Database tests use only `TEST_DATABASE_URL` (never `DATABASE_URL`: they truncate every table). `test/global-setup.ts`
  applies the migrations to it; `test/db.ts` gives `testPrisma()` and `resetDatabase()`. Test files run one at a time.
  `testPrisma()` connects as that URL's user (a superuser: fixtures, past row-level security); the app under test and
  `appPrisma()` connect as `shipscope_flags_app` (`test/app-role.ts`, created by the global setup, no superuser), so
  the policies apply to them as on the server.
  E2e tests sign in with `signIn(prisma, role)` and call the API through `as(app, cookie)` (`test/auth.ts`);
  `test/auth.e2e-spec.ts` runs the real sign-in against a fake provider in the test process.
- Frontend tests use Vitest (jsdom, React Testing Library) with explicit imports from `vitest`, next to the code as
  `*.test.ts(x)` — never `*.spec.ts`, which the backend's Vitest collects across the whole repo. Build data with
  `frontend/src/test/factories.ts` and pin the clock (`vi.setSystemTime`) for date rules; mock `../api/client` in
  store tests.

## Commits, versions, releases

- Commit messages (and PR titles) follow Conventional Commits: `<type>(<scope>)!: <description>`, imperative, no
  trailing period, ≤ 72 characters. Scope is optional: `SHPFL`, `api`, `frontend`, `deps`, … Check one with
  `npm run lint:commit -- "fix(api): …"`; `npm run hooks:install` enables the local `commit-msg` hook.
- The type decides the release: `feat` → MINOR, `fix`/`perf` → PATCH, `!` or `BREAKING CHANGE:` → MAJOR (in 0.y.z:
  breaking → MINOR, everything else → PATCH); `docs`, `test`, `ci`, `build`, `chore`, `refactor`, `style` release
  nothing. Pick the type by the effect on users, not by the files touched.
- Every push to `main` runs `release.yml`: it may add a `chore(release): X.Y.Z` commit by `github-actions[bot]`, then
  tags `vX.Y.Z` and creates a GitHub Release. So **fetch and merge `origin/main` before pushing to it**, or the push is
  rejected.
- Do not edit `version` fields or `CHANGELOG.md` by hand; the workflow does that. Exception: a deliberate manual
  release (`npm run release -- <version>`, see `RELEASING.md`). Released tags are never moved or deleted.
