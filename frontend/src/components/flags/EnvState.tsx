import clsx from "clsx";
import { ENV_LABEL } from "../../lib/labels";
import type { Environment, EnvironmentState } from "../../types";

/** A flag's state in one environment as the canvas draws it: a switch shape that only shows (changes are made in the flag's panel). */
export function EnvState({ env, state }: { env: Environment; state: EnvironmentState }) {
  const label = `${state.enabled ? "On" : "Off"} in ${ENV_LABEL[env]}`;
  return (
    <span
      role="img"
      aria-label={label}
      title={`${label} · last changed by ${state.updatedBy}`}
      className={clsx("relative inline-block h-6 w-[42px] rounded-full align-middle", state.enabled ? "bg-ink" : "bg-nav-active")}
    >
      <span className={clsx("absolute top-[3px] h-[18px] w-[18px] rounded-full bg-card shadow-sm", state.enabled ? "right-[3px]" : "left-[3px]")} />
    </span>
  );
}
