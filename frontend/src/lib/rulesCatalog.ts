import { CHECK_IN_GRACE_MS } from "./businessLogic";

/** What a rule does when it applies: refuses the change, flags a risk, or only sorts and labels. */
export type RuleEffect = "blocks" | "warns" | "ranks";

export interface RuleEntry {
  /** The rule's number and name in packages/shared/src/rules.ts ("Rule 2 — Environment promotion order"); checked by the test. */
  rule: number;
  codeName: string;
  title: string;
  effect: RuleEffect;
  text: string;
}

export const RULE_EFFECT_LABEL: Record<RuleEffect, string> = {
  blocks: "refuses the change",
  warns: "warns",
  ranks: "sorts and labels",
};

const graceMinutes = CHECK_IN_GRACE_MS / 60_000;

/**
 * The rules the dashboard and the API both enforce (packages/shared/src/rules.ts), in plain words for the Rules page, in
 * the order of their numbers there. The removal threshold of rule 1 is the one setting; the rest are fixed.
 */
export const RULES: RuleEntry[] = [
  {
    rule: 1,
    codeName: "Stale detection",
    title: "Removal candidates",
    effect: "ranks",
    text: "A release flag that has been on in every environment for longer than the threshold above is a candidate for removal and is listed under “to clean up”. The clock starts at its last change in any environment.",
  },
  {
    rule: 2,
    codeName: "Environment promotion order",
    title: "Turning on: test, then QA, then PROD",
    effect: "blocks",
    text: "A flag is turned on in QA only once it is on in test, and in PROD only once it is on in QA. A flag that depends on another is turned on in an environment only where that one is already on.",
  },
  {
    rule: 3,
    codeName: "Disabling order and dependents",
    title: "Turning off: PROD, then QA, then test",
    effect: "blocks",
    text: "A flag is turned off from the top, so it is never on above an environment where it is off. It cannot be turned off where a flag that depends on it is still on.",
  },
  {
    rule: 4,
    codeName: "Build-time vs runtime consistency",
    title: "Build-time values match the flag",
    effect: "warns",
    text: "A service that also carries a value built into its code disagrees with the flag where the two differ, and would switch to that value once the flag is gone. A value not recorded for an environment counts as unknown.",
  },
  {
    rule: 5,
    codeName: "Safe retirement",
    title: "Retiring a flag changes nothing",
    effect: "blocks",
    text: "A flag is retired only when no flag depends on it and every service has removed it from its code or falls back to a recorded build-time value equal to the flag's state today.",
  },
  {
    rule: 6,
    codeName: "Drift between services",
    title: "Services that may use an old value",
    effect: "warns",
    text: `A service that has not read an environment since the flag changed there (after ${graceMinutes} minutes), or that only reads a built-in value different from the flag, may behave differently from the others. An environment a service never read is not counted.`,
  },
  {
    rule: 7,
    codeName: "Attention prioritization",
    title: "What needs attention first",
    effect: "ranks",
    text: "Flags are ordered by what is most likely to cause inconsistency: drift between services first, then a build-time value that differs from the flag, then a passed review date or a removal candidate.",
  },
];
