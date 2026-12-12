import clsx from "clsx";
import { ENVIRONMENTS, type Environment, type Flag, type FlagServiceBinding, type ReadMode } from "../../types";
import { driftRisks } from "../../lib/businessLogic";
import { serviceLabel } from "../../lib/labels";
import { useStore } from "../../state/useStore";
import { StatusPill } from "../common/StatusPill";

const READ_MODE_LABEL: Record<ReadMode, string> = {
  runtime: "runtime only",
  "build-time": "build-time only",
  both: "build-time + runtime",
};

const CYCLE: Array<boolean | undefined> = [undefined, true, false];

function nextValue(value: boolean | undefined): boolean | undefined {
  return CYCLE[(CYCLE.indexOf(value) + 1) % CYCLE.length];
}

export function BindingCard({
  flag,
  binding,
  editable,
  onChange,
}: {
  flag: Flag;
  binding: FlagServiceBinding;
  editable: boolean;
  onChange: (patch: Partial<FlagServiceBinding>) => void;
}) {
  const { services } = useStore();
  const svc = serviceLabel(services, binding.serviceId);
  const drift = driftRisks(flag, services).filter((r) => r.serviceId === binding.serviceId);
  const carriesConstant = binding.readMode !== "runtime" && !binding.removedFromCode;

  function setEnv(env: Environment) {
    const next = { ...binding.buildTimeValues };
    const value = nextValue(next[env]);
    if (value === undefined) delete next[env];
    else next[env] = value;
    onChange({ buildTimeValues: next });
  }

  return (
    <div className="rounded-md border border-line bg-card/60 px-3.5 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{svc.name}</p>
          <p className="text-shell text-[11px] text-muted">{svc.key}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {drift.length > 0 && (
            <StatusPill state="problem" title={`May disagree with the flag in ${drift.map((r) => r.environment).join(", ")}`}>
              Drift
            </StatusPill>
          )}
          {binding.removedFromCode && <StatusPill state="ok">Removed from code</StatusPill>}
        </div>
      </div>

      {!binding.removedFromCode && (
        <div className="mt-3 flex items-center justify-between gap-3">
          <span id={`reads-${flag.key}-${binding.serviceId}`} className="text-[11px] text-muted">
            Reads flag from
          </span>
          <select
            aria-labelledby={`reads-${flag.key}-${binding.serviceId}`}
            value={binding.readMode}
            disabled={!editable}
            onChange={(e) => onChange({ readMode: e.target.value as ReadMode })}
            className="dis-input dis-input--sm disabled:opacity-50"
          >
            {(Object.keys(READ_MODE_LABEL) as ReadMode[]).map((m) => (
              <option key={m} value={m}>
                {READ_MODE_LABEL[m]}
              </option>
            ))}
          </select>
        </div>
      )}

      {carriesConstant && (
        <div className="mt-3">
          <p className="text-[11px] text-muted">
            Value in this service's code. Runtime wins while the flag exists; if the flag is removed the service falls back to this.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ENVIRONMENTS.map((env) => {
              const value = binding.buildTimeValues?.[env];
              const runtime = flag.environments[env].enabled;
              const mismatch = value !== undefined && value !== runtime;
              return (
                <button
                  key={env}
                  type="button"
                  disabled={!editable}
                  onClick={() => setEnv(env)}
                  title={
                    value === undefined
                      ? "Not recorded — click to set"
                      : mismatch
                        ? `Runtime is ${runtime ? "ON" : "OFF"}; removing the flag would switch this service to ${value ? "ON" : "OFF"}`
                        : "Matches runtime"
                  }
                  className={clsx(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:cursor-default",
                    value === undefined && "border-dashed border-line text-muted",
                    value !== undefined && !mismatch && "border-line text-ink-2",
                    mismatch && "border-waiting-line bg-waiting-bg text-waiting",
                  )}
                >
                  {env} {value === undefined ? "?" : value ? "ON" : "OFF"}
                  {mismatch && " ≠ runtime"}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <label className={clsx("mt-3 flex items-center gap-2 text-[11px] text-muted", editable ? "cursor-pointer" : "opacity-60")}>
        <input
          type="checkbox"
          checked={!!binding.removedFromCode}
          disabled={!editable}
          onChange={(e) => onChange({ removedFromCode: e.target.checked })}
          className="h-3.5 w-3.5 accent-violet"
        />
        Flag has been removed from this service's code
      </label>
    </div>
  );
}
