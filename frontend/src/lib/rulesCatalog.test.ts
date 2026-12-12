import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RULES } from "./rulesCatalog";

const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../packages/shared/src/rules.ts"), "utf8");

describe("the Rules page's list", () => {
  it("RULES-01: names every rule of packages/shared/src/rules.ts, by its number and name, in order", () => {
    const inCode = [...source.matchAll(/Rule (\d+) — ([^.(\n]+?)\s*(?:\(|\.|\n)/g)].map((m) => [Number(m[1]), m[2]!.trim()]).sort((a, b) => +a[0]! - +b[0]!);
    expect(inCode.length).toBeGreaterThan(0);
    expect(RULES.map((r) => [r.rule, r.codeName])).toEqual(inCode);
  });
});
