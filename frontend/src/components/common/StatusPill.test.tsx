/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StatusPill, Tag, type PillState } from "./StatusPill";
import { SuiteIcon } from "./suiteIcons";
import { SUITE_ICONS, type SuiteIconName } from "./suiteIconShapes";

// The suite's StatusPill (dis-pill, always an icon and a word) and its icons, the shapes of the pinned copy.

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");

/** The shapes of an icon file: each <path>/<circle> with its attributes, in order. */
function shapesOf(svg: string) {
  return [...svg.matchAll(/<(path|circle) ([^>]*?)\/>/g)].map(([, tag, attrs]) => [
    tag,
    Object.fromEntries([...attrs!.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]])),
  ]);
}

afterEach(cleanup);

describe("the suite's icons and StatusPill", () => {
  it("PILL-01: every icon has the shapes of the pinned copy, under the suite's root", () => {
    for (const name of Object.keys(SUITE_ICONS) as SuiteIconName[]) {
      const file = read(`design/icons/${name}.svg`);
      expect(file).toMatch(/viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/);
      expect(SUITE_ICONS[name], name).toEqual(shapesOf(file));
      const { container } = render(<SuiteIcon name={name} />);
      const svg = container.querySelector("svg")!;
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("stroke-width")).toBe("2");
      expect(shapesOf(svg.outerHTML.replaceAll("></path>", "/>").replaceAll("></circle>", "/>"))).toEqual(shapesOf(file));
      cleanup();
    }
  });

  it("PILL-02: a pill is dis-pill of its state with that state's icon before the word; a Tag has no icon", () => {
    for (const state of ["ok", "progress", "waiting", "problem", "neutral"] as PillState[]) {
      const { container } = render(<StatusPill state={state}>Live</StatusPill>);
      const pill = container.firstElementChild!;
      expect(pill.className).toBe(`dis-pill dis-pill--${state}`);
      expect(pill.firstElementChild!.tagName.toLowerCase()).toBe("svg");
      expect(shapesOf(pill.innerHTML.replaceAll("></path>", "/>").replaceAll("></circle>", "/>"))).toEqual(SUITE_ICONS[state]);
      expect(pill.textContent).toBe("Live");
      cleanup();
    }
    const { container } = render(<Tag>release</Tag>);
    expect(container.firstElementChild!.className).toBe("dis-tag");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("PILL-03: the old Badge is gone and nothing draws a state without the pill", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx$/.test(f) && !f.endsWith(".test.tsx"));
    for (const f of files) expect(read(f), f).not.toMatch(/<Badge\b|common\/Badge|common\/ThemeToggle|layout\/TopBar|layout\/NavTabs/);
  });
});
