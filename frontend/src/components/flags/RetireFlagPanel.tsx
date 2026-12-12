import { useState } from "react";
import { useStore } from "../../state/useStore";
import { canRetire } from "../../lib/businessLogic";
import { canEditFlags } from "../../lib/permissions";
import type { Flag } from "../../types";
import { IconAlertTriangle, IconCheck } from "../icons";

export function RetireFlagPanel({ flag, onRetired }: { flag: Flag; onRetired: () => void }) {
  const { flags, services, role, retireFlag } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = canRetire(flag, flags, (id) => services.find((s) => s.id === id)?.key ?? id);
  const editable = canEditFlags(role);

  return (
    <section>
      <h3 className="text-shell text-[10px] font-semibold uppercase tracking-widest text-muted">Removing this flag</h3>

      {check.allowed ? (
        <p className="mt-3 flex items-start gap-2 rounded-md border border-ok-line bg-ok-bg px-3.5 py-3 text-xs text-ink-2">
          <IconCheck width={14} height={14} className="mt-0.5 shrink-0 text-ok" />
          Safe to remove: no service depends on it, and every service either dropped it from code or falls back to the same value it has now.
        </p>
      ) : (
        <div className="mt-3 rounded-md border border-waiting-line bg-waiting-bg px-3.5 py-3">
          <p className="flex items-center gap-2 text-xs font-medium text-waiting">
            <IconAlertTriangle width={13} height={13} />
            Not safe to remove yet — a feature could silently switch off
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-ink-2">
            {check.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}

      {editable && (
        <div className="mt-3 flex items-center gap-2">
          {!confirming ? (
            <button
              type="button"
              disabled={!check.allowed}
              onClick={() => setConfirming(true)}
              className="text-shell rounded-md border border-line px-3.5 py-2 text-xs font-medium text-ink-2 transition-colors hover:border-problem-line hover:text-problem disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-line disabled:hover:text-ink-2"
            >
              Retire flag
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const result = await retireFlag(flag.key);
                  setBusy(false);
                  if (result.ok) onRetired();
                  else setError(result.reason ?? "Could not retire the flag.");
                }}
                className="text-shell rounded-md bg-problem px-3.5 py-2 text-xs font-semibold text-card"
              >
                Confirm — remove {flag.key}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="text-shell text-xs text-muted hover:text-ink">
                Cancel
              </button>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-xs text-problem">
          {error}
        </p>
      )}
    </section>
  );
}
