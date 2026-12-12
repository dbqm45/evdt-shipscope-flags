import type { ReactNode } from "react";
import { SuiteIcon } from "./suiteIcons";

/** The suite's five states: done, in progress, waiting (for a person or a gate), a problem, nothing yet. */
export type PillState = "ok" | "progress" | "waiting" | "problem" | "neutral";

/** The suite's StatusPill (`dis-pill`): always the state's icon and a word. Only for a state; a type or a key is a Tag. */
export function StatusPill({ state, children, title }: { state: PillState; children: ReactNode; title?: string }) {
  return (
    <span className={`dis-pill dis-pill--${state}`} title={title}>
      <SuiteIcon name={state} size={14} />
      <span>{children}</span>
    </span>
  );
}

/** A neutral tag (`dis-tag`): a type, a key, a role. Never a state. */
export function Tag({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span className="dis-tag" title={title}>
      {children}
    </span>
  );
}
