/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The suite's look (F1 of the suite redesign): colours only from the pinned tokens (src/design/tokens.css, a copy of
// dbqm45/di-contract design/), Inter served by the app itself, light only.

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const css = read("index.css");
const tokens = read("design/tokens.css");
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f) && !f.startsWith("design") && !f.endsWith("look.test.ts"))
  .map((f) => ({ file: f, text: read(f) }));

describe("the suite's look", () => {
  it("LOOK-01: index.css writes no colour out and imports the pinned tokens, the shared classes in a layer and Inter", () => {
    const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch|oklab)a?\(/i);
    expect(code).toContain('@import "./design/tokens.css";');
    expect(code).toContain('@import "./design/components.css" layer(components);');
    expect(code).toContain('src: url("./design/fonts/inter-latin.woff2")');
    expect(code).toContain('src: url("./design/fonts/inter-latin-ext.woff2")');
  });

  it("LOOK-02: Tailwind's palette is off and every colour of the theme is a token", () => {
    const theme = css.match(/@theme \{([\s\S]*?)\n\}/)![1];
    expect(theme).toContain("--color-*: initial;");
    const colours = [...theme.matchAll(/--color-([a-z0-9-]+): ([^;]+);/g)];
    expect(colours.length).toBeGreaterThan(20);
    for (const [, name, value] of colours) {
      const token = value.match(/^var\(--([a-z0-9-]+)\)$/)?.[1];
      expect(token, `--color-${name}`).toBeDefined();
      expect(tokens, `--${token} is a suite token`).toMatch(new RegExp(`^\\s*--${token}:`, "m"));
    }
  });

  it("LOOK-03: no class of the old dark palette is left, and there is no theme switch", () => {
    const old = /(?<![\w-])[a-z]+-(ink-\d{3}|mist-\d{3}|signal-(on|off|warn|critical|info)|accent(-dim|-glow)?|logo-(bg|fg))(?![\w-])/;
    expect(sources.length).toBeGreaterThan(20);
    for (const { file, text } of sources) {
      expect(text, file).not.toMatch(old);
      expect(text, file).not.toMatch(/data-theme|dataset\.theme|shipscope-theme/);
    }
    expect(css).not.toMatch(/data-theme|color-scheme: dark/);
    expect(css).toContain("color-scheme: light;");
  });
});
