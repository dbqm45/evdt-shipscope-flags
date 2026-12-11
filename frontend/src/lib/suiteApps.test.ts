/// <reference types="node" />
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { appInitials, groupApps, isSuiteAppsList, markOf, safeAppUrl, type SuiteAppsList } from "./suiteApps";
import { scopeSuiteTokens } from "./suiteTokens";

// The suite's app switcher (di-contract 0.38.0): the menu DI Decision, DI Release and DI Definition have, from
// GET /api/suite/apps.

// Read from disk: Vitest empties a CSS import, ?raw included, and Vite turns new URL(…, import.meta.url) into an asset.
const read = (path: string) => readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), path), "utf8");
const tokens = read("../design/tokens.css");
const components = read("../design/components.css");
const grid = read("../design/icons/grid.svg");
const switcherSource = read("../components/layout/SuiteSwitcher.tsx");

const LIST: SuiteAppsList = {
  organization: "acme",
  current: "di-release-control",
  apps: [
    { app: "di-admin", name: "Admin Console", url: "https://id.example.com/admin", access: true },
    { app: "di-release-control", name: "DI Release Control", url: "https://release-control.example.com", access: true },
    { app: "di-channels", name: "DI Channels", url: null, access: true },
    { app: "di-release", name: "DI Release", url: "https://release.example.com", access: false },
    { app: "evil", name: "Evil", url: "javascript:alert(1)", access: true },
  ],
};

describe("the suite app switcher's rules", () => {
  it('SW-01: "Your apps" holds the current one and those with a role and a page; the rest say why', () => {
    const { mine, more } = groupApps(LIST);
    expect(mine.map((a) => a.app)).toEqual(["di-admin", "di-release-control"]);
    expect(more.map((a) => [a.app, a.note])).toEqual([
      ["di-channels", "No page here"],
      ["di-release", "No access"],
      ["evil", "No page here"],
    ]);
  });

  it("SW-02: the current application is always there, even when the list leaves it out", () => {
    const { mine, more } = groupApps({ ...LIST, apps: [] });
    expect(mine).toEqual([{ app: "di-release-control", name: "DI Release Control", url: null, access: true }]);
    expect(more).toEqual([]);
  });

  it("SW-03: only https (http on localhost) without user info is a link", () => {
    expect(safeAppUrl("https://id.example.com/admin")).toBe("https://id.example.com/admin");
    expect(safeAppUrl("http://localhost:5173/")).toBe("http://localhost:5173/");
    for (const bad of ["javascript:alert(1)", "http://example.com", "https://u:p@example.com", null, 7, "not a url"]) expect(safeAppUrl(bad)).toBeNull();
    expect(appInitials("DI Release Control")).toBe("DR");
    expect(appInitials("")).toBe("?");
  });

  it("SW-04: only an answer with a list is shown", () => {
    expect(isSuiteAppsList(LIST)).toBe(true);
    for (const v of [{ apps: null }, null, "x", { organization: "acme", current: "x", apps: [{ app: "x" }] }]) expect(isSuiteAppsList(v)).toBe(false);
  });

  it("SW-05: the pinned tokens are scoped to the popover, so the dashboard's own --font-sans and --font-mono stay", () => {
    const css = scopeSuiteTokens(tokens);
    expect(css).not.toContain(":root");
    expect(css).toMatch(/^\.dis-switcher \{/m);
    expect(css).toMatch(/--font-sans:/);
    expect(() => scopeSuiteTokens(".x {}")).toThrow(/:root/);
    // The shared classes touch nothing outside dis-* (else they would restyle the dashboard).
    const selectors = components
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\([^()]*\)/g, "()")
      .match(/[^{}]+(?=\{)/g)!
      .flatMap((s: string) => s.split(","))
      .map((s: string) => s.trim())
      .filter((s: string) => s && !s.startsWith("@"));
    expect(selectors.filter((s) => !/^[a-z]*\.dis-/.test(s))).toEqual([]);
  });

  it("SW-06: marks come from the pinned copy by client id", () => {
    const marks = { "../../design/marks/di-release-control.svg": "data:image/svg+xml,x" };
    expect(markOf("di-release-control", marks)).toBe("data:image/svg+xml,x");
    expect(markOf("new-app", marks)).toBeNull();
  });

  it("SW-07: the grid icon is the copy's", () => {
    const circles = [...grid.matchAll(/<circle cx="(\d+)" cy="(\d+)" r="([\d.]+)"\/>/g)].map((m) => [m[1], m[2], m[3]]);
    expect(circles).toHaveLength(9);
    expect(new Set(circles.map((c) => c[2]))).toEqual(new Set(["1.6"]));
    expect(switcherSource).toContain("[5, 12, 19].flatMap((cy) => [5, 12, 19].map((cx) =>");
    expect(new Set(circles.flatMap((c) => [c[0], c[1]]))).toEqual(new Set(["5", "12", "19"]));
  });
});
