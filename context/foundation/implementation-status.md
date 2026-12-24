# Implementation status

Where each requirement of `prd.md` stands in the code, as of version 0.6 (2026-10-26). Update a row when a change
moves it; `docs/TODO.md` holds the planned work in detail. Status: **done**, **partial** (what is missing is named),
**open**.

## Functional requirements

| FR | Requirement (short) | Status | Where / what is missing |
| --- | --- | --- | --- |
| FR-001 | Log in via SSO (organization's identity provider) | done | Any OIDC provider (`src/auth/`, `APP_URL`/`OIDC_*`): code flow with PKCE run by the API, server-side sessions, role from the provider's claims. Keycloak in docker compose for local tests; the organisation's provider is configured, not coded. With the suite's identity service (`OIDC_ORGANIZATION`) the top bar also has the suite's app switcher (`GET /api/suite/apps`, di-contract 0.38.0). |
| FR-002 | Break-glass login for an Admin | done | Password kept in the organisation's secrets vault, only its scrypt hash on the server (`BREAK_GLASS_PASSWORD_HASH`, `npm run break-glass:new`); a one-hour Admin session, every use and failed attempt in the audit log and on the webhook, 5 attempts per 15 min per address. |
| FR-018 | Several organizations on one installation, each seeing only its own data | done | `docs/plan-wielodostepnosc.md`, steps 1–4 (0.7.15–0.7.18): an `organization` column on every table, row-level security with `FORCE` and `scoped()` in `src/organization.ts`, organizations and the role in each from the ID token (`membershipsFromClaims()`), the session's organization (`POST /api/session/organization`, the top bar's switcher), credentials and webhooks per organization; `OIDC_ORGANIZATION` is the default organization. Isolation tests: `test/organizations.e2e-spec.ts`. |
| FR-003 | Admin registers a service and gets a credential; lists services | done | `POST /api/services`, Services tab. Admin only, in the UI and on the server (a change needs Admin unless a route names another role, `AuthGuard`). |
| FR-004 | — | — | Not used in `prd.md`. |
| FR-005 | Admin revokes/rotates a service credential | done | `POST /api/services/:id/credential`: 24 h grace, or immediate revoke. |
| FR-006 | Create a flag typed `release` or `feature`; stale `release` flags flagged | done | The stale threshold is set by an Admin on the Rules page (1–365 days, default 30; `GET/PUT /api/settings/rules`). |
| FR-007 | Assign a flag to services | done | At creation (`POST /api/flags`); bindings editable per service. |
| FR-008 | Set state per environment | done | `PATCH /api/flags/:key/environments/:env`, enforcing promotion order and dependencies on the server. |
| FR-009 | Matrix view grouped by service | done | Flags tab → "By service": each service's flags, read mode and state per environment, with drift marks. |
| FR-010 | Viewer sees but cannot change | done | Enforced by the API (`AuthGuard`, `@RequireRole()`) and mirrored in the UI. |
| FR-011 | Service reads its assigned flags with its own credential | done | `GET /api/v1/sdk/flags`, contract in `docs/sdk-api.md`, OpenAPI 3.1 spec in `docs/sdk-api.openapi.json` (checked against real answers by `test/sdk-openapi.e2e-spec.ts`). |
| FR-012 | Client caches last-known state, works when the service is down | done | Reference client `sdk/client.ts` (memory + disk cache, defaults). Whether the 5 pilot services adopt it is Open Question 2. |
| FR-013 | Change reaches services within 60 s | done | Clients poll at most every 60 s (`docs/sdk-api.md`, `sdk/client.ts`); the dashboard flags a service that has not read a change. |
| FR-014 | Every state change in an audit log | done | Logged on the server with the signed-in user as the author (never from the request body), paged and filtered, kept two years (`AUDIT_RETENTION_DAYS`); break-glass sign-ins and failed attempts too. |
| FR-015 | Flag change history in the dashboard | done | Flag panel "Recent history", Audit log tab. |
| FR-016 | Notifications on change, per flag or globally | done | Notifications page: a switch for all flags, or per flag (`notify`, Admins in the UI); two retries, then a `notification-failed` audit entry. Prod changes only. |
| FR-017 | Per flag and service: build-time or runtime read | done | Read mode and build-time values per binding (entered by hand), with mismatch warnings and retirement checks. |

## Business logic (`prd.md` → Business Logic)

| Rule | Status | Where |
| --- | --- | --- |
| 1. Stale detection | done | `isStaleCandidate` with the threshold from the Rules page. |
| 2. Promotion order | done | `canEnable` enables test → qa → prod in order; `canDisable` switches off from the top (prod → qa → test), so a flag is never ON above an environment where it is OFF. |
| 3. Attention prioritization | done | `driftRisks` and `attentionItems`/`byAttention` from per-environment check-ins; default sort of the flag list. |

## Non-goals and open questions

Non-goals as in `prd.md`; multiple organizations left them on 2026-12-24 (FR-018), projects inside one stay out. Open Question 1 (audit retention) is decided: entries are kept two years
(`AUDIT_RETENTION_DAYS`, default 730) and older ones deleted daily by the API. Open Question 2 (validating FR-012
across the pilot services) is still open.
