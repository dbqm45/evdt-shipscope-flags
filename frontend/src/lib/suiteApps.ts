/**
 * The suite's app switcher (di-contract 0.38.0), the menu DI Decision, DI Release and DI Definition have: pure helpers
 * behind components/layout/SuiteSwitcher.tsx. The list comes from GET /api/suite/apps (the API asks the suite's
 * identity service for the signed-in person's applications in OIDC_ORGANIZATION).
 */

export interface SuiteApp {
  app: string;
  name: string;
  url: string | null;
  access: boolean;
}

export interface SuiteAppsList {
  organization: string;
  current: string;
  apps: SuiteApp[];
}

/** Whether an answer of /api/suite/apps is a list to show (`{ apps: null }` and anything else is not). */
export function isSuiteAppsList(value: unknown): value is SuiteAppsList {
  if (!value || typeof value !== "object") return false;
  const o = value as Record<string, unknown>;
  return (
    typeof o.organization === "string" &&
    typeof o.current === "string" &&
    Array.isArray(o.apps) &&
    o.apps.every(
      (a) =>
        !!a &&
        typeof a === "object" &&
        typeof (a as SuiteApp).app === "string" &&
        typeof (a as SuiteApp).name === "string" &&
        typeof (a as SuiteApp).access === "boolean",
    )
  );
}

/** A page address the contract allows: https (http only on localhost), no user info; else null. */
export function safeAppUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    if (u.username || u.password) return null;
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    return u.protocol === "https:" || (u.protocol === "http:" && local) ? url : null;
  } catch {
    return null;
  }
}

/** Up to two initials, for a tile without a mark. */
export const appInitials = (name: string) =>
  name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";

export type GroupedApp = SuiteApp & { note?: string };

/**
 * "Your apps": the current one (always, even when the list leaves it out) and those with a role and a page. "More in
 * the suite": the rest, with why there is no link.
 */
export function groupApps(list: SuiteAppsList, currentName = "DI Release Control"): { mine: GroupedApp[]; more: GroupedApp[] } {
  const all = list.apps.some((a) => a.app === list.current) ? list.apps : [{ app: list.current, name: currentName, url: null, access: true }, ...list.apps];
  const mine = all.filter((a) => a.app === list.current || (a.access && safeAppUrl(a.url)));
  const more = all.filter((a) => !mine.includes(a)).map((a) => ({ ...a, note: !a.access ? "No access" : "No page here" }));
  return { mine, more };
}

/** The mark of an application from the pinned copy (design/marks/<client id>.svg), by the file's URL; null when absent. */
export function markOf(app: string, marks: Record<string, string>): string | null {
  return Object.entries(marks).find(([path]) => path.endsWith(`/marks/${app}.svg`))?.[1] ?? null;
}
