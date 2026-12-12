import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { useStore } from "../../state/useStore";
import { attentionItems, canDisable, canEnable, daysFullyOn, isStaleCandidate, migrationProgress } from "../../lib/businessLogic";
import { canEditFlags } from "../../lib/permissions";
import { useAuditLog } from "../../lib/useAuditLog";
import { ENVIRONMENTS, type Environment, type Flag } from "../../types";
import { ENV_LABEL } from "../../lib/labels";
import { StatusDot } from "../common/StatusDot";
import { Toggle } from "../common/Toggle";
import { LifecycleBadge, ReviewBadge, TypeBadge } from "./FlagBadges";
import { parseTags } from "../../lib/tags";
import { BindingCard } from "./BindingCard";
import { RetireFlagPanel } from "./RetireFlagPanel";
import { IconAlertTriangle, IconLock, IconX } from "../icons";

function actionLabel(action: string): string {
  return action.replace(/-/g, " ");
}

export function FlagDrawer({ flag, onClose }: { flag: Flag; onClose: () => void }) {
  const { role, toggleEnvironment, flags, services, staleThresholdDays, updateBinding, updateFlagMeta } = useStore();
  const [blockedNotice, setBlockedNotice] = useState<{ env: Environment; reason: string } | null>(null);
  const editable = canEditFlags(role);
  const migration = migrationProgress(flag);
  const stale = isStaleCandidate(flag, staleThresholdDays);
  // Stale and review dates have their own notices; this lists what may make services disagree.
  const risks = attentionItems(flag, services).filter((i) => i.weight >= 2);

  const { entries: history } = useAuditLog({ flagKey: flag.key, limit: 8 });

  const [pendingEnv, setPendingEnv] = useState<Environment | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  /** Details and service edits save on their own; show why one was refused. */
  async function save(action: Promise<{ ok: boolean; reason?: string }>) {
    const result = await action;
    setActionError(result.ok ? null : (result.reason ?? "The change was not saved."));
  }

  async function handleToggle(env: Environment) {
    setBlockedNotice(null);
    setPendingEnv(env);
    const result = await toggleEnvironment(flag.key, env);
    setPendingEnv(null);
    if (!result.ok && result.reason) {
      setBlockedNotice({ env, reason: result.reason });
    }
  }

  return (
    <AnimatePresence>
      <motion.div
        key="backdrop"
        className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-sm"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.aside
        key="panel"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col border-l border-line bg-frame shadow-2xl"
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", stiffness: 320, damping: 34 }}
      >
        <div className="flex items-start justify-between border-b border-line px-6 py-5">
          <div>
            <div className="flex items-center gap-2">
              <TypeBadge type={flag.type} />
              <LifecycleBadge flag={flag} />
              <ReviewBadge flag={flag} />
            </div>
            <h2 className="text-shell mt-2 text-lg font-semibold text-ink">{flag.key}</h2>
            <p className="mt-1 max-w-sm text-xs text-muted">{flag.description}</p>
            {flag.dependsOn && (
              <p className="text-shell mt-2 text-[11px] text-muted">
                requires <span className="text-ink-2">{flag.dependsOn}</span> to be on first
              </p>
            )}
          </div>
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-hover hover:text-ink">
            <IconX width={18} height={18} />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {stale && (
            <div className="flex items-start gap-2 rounded-md border border-problem-line bg-problem-bg px-3 py-2.5 text-xs text-ink-2">
              <IconAlertTriangle width={14} height={14} className="mt-0.5 shrink-0 text-problem" />
              <span>
                Fully on in every environment for {daysFullyOn(flag)} days — past the {staleThresholdDays}-day stale threshold. Consider removing this release
                flag and cleaning up its guard code.
              </span>
            </div>
          )}

          {risks.length > 0 && (
            <section aria-label="Needs attention" className="space-y-1.5 rounded-md border border-waiting-line bg-waiting-bg px-3 py-2.5 text-xs text-ink-2">
              <p className="flex items-center gap-1.5 font-semibold text-waiting">
                <IconAlertTriangle width={14} height={14} />
                Needs attention
              </p>
              <ul className="list-disc space-y-1 pl-5">
                {risks.map((r) => (
                  <li key={r.reason}>{r.reason}</li>
                ))}
              </ul>
            </section>
          )}

          {actionError && (
            <p role="alert" className="rounded-md border border-problem-line px-3.5 py-2.5 text-xs text-problem">
              Not saved: {actionError}
            </p>
          )}
          <section>
            <h3 className="text-shell text-[10px] font-semibold uppercase tracking-widest text-muted">Details</h3>
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="text-muted">Owner</span>
                <input
                  key={`owner-${flag.owner}`}
                  defaultValue={flag.owner ?? ""}
                  disabled={!editable}
                  onBlur={(e) => e.target.value.trim() !== (flag.owner ?? "") && void save(updateFlagMeta(flag.key, { owner: e.target.value.trim() }))}
                  className="text-shell mt-1 w-full rounded-sm border border-line bg-card px-2.5 py-1.5 text-ink outline-none disabled:opacity-60"
                />
              </label>
              <label className="block">
                <span className="text-muted">Review by</span>
                <input
                  type="date"
                  key={`review-${flag.reviewBy}`}
                  defaultValue={flag.reviewBy?.slice(0, 10) ?? ""}
                  disabled={!editable}
                  onBlur={(e) =>
                    e.target.value !== (flag.reviewBy?.slice(0, 10) ?? "") && void save(updateFlagMeta(flag.key, { reviewBy: e.target.value || undefined }))
                  }
                  className="text-shell mt-1 w-full rounded-sm border border-line bg-card px-2.5 py-1.5 text-ink outline-none disabled:opacity-60"
                />
              </label>
              <label className="col-span-2 block">
                <span className="text-muted">Tags (comma separated)</span>
                <input
                  key={`tags-${(flag.tags ?? []).join(",")}`}
                  defaultValue={(flag.tags ?? []).join(", ")}
                  disabled={!editable}
                  onBlur={(e) => {
                    const next = parseTags(e.target.value);
                    if (next.join(",") !== (flag.tags ?? []).join(",")) void save(updateFlagMeta(flag.key, { tags: next }));
                  }}
                  className="text-shell mt-1 w-full rounded-sm border border-line bg-card px-2.5 py-1.5 text-ink outline-none disabled:opacity-60"
                />
              </label>
              <label className="col-span-2 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={flag.notify ?? false}
                  disabled={role !== "admin"}
                  onChange={(e) => void save(updateFlagMeta(flag.key, { notify: e.target.checked }))}
                  className="accent-violet disabled:opacity-60"
                />
                <span className="text-ink-2">Notify about prod changes of this flag</span>
                <span className="text-muted">{role === "admin" ? "(also when notifications are off for all flags)" : "(Admins only)"}</span>
              </label>
            </div>
          </section>

          <section>
            <h3 className="text-shell text-[10px] font-semibold uppercase tracking-widest text-muted">Environment state</h3>
            <div className="mt-3 space-y-2">
              {ENVIRONMENTS.map((e) => {
                const state = flag.environments[e];
                // The rule for the next toggle: enabling follows test → qa → prod, disabling goes back down.
                const check = state.enabled ? canDisable(flag, e, flags) : canEnable(flag, e, flags);
                const locked = editable && !check.allowed;
                return (
                  <div key={e} className="rounded-md border border-line bg-card/60 px-3.5 py-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <StatusDot tone={state.enabled ? "on" : "off"} pulse={state.enabled} size={8} />
                        <span className="text-shell text-sm font-medium text-ink">{ENV_LABEL[e]}</span>
                        {locked && <IconLock width={12} height={12} className="text-waiting" />}
                      </div>
                      <Toggle
                        checked={state.enabled}
                        disabled={!editable || locked || pendingEnv !== null}
                        tone={locked ? "warn" : "on"}
                        onClick={() => void handleToggle(e)}
                      />
                    </div>
                    <p className="text-shell mt-1.5 pl-[18px] text-[11px] text-muted">
                      last changed by {state.updatedBy} · {new Date(state.updatedAt).toLocaleDateString()}
                    </p>
                    {locked && check.reason && (
                      <p className="mt-2 flex items-center gap-1.5 pl-[18px] text-[11px] text-waiting">
                        <IconLock width={11} height={11} />
                        {check.reason}
                      </p>
                    )}
                    {blockedNotice?.env === e && (
                      <motion.p
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        className="mt-2 flex items-center gap-1.5 rounded border border-waiting-line bg-waiting-bg px-2 py-1.5 text-[11px] text-waiting"
                      >
                        <IconLock width={11} height={11} />
                        {blockedNotice.reason}
                      </motion.p>
                    )}
                  </div>
                );
              })}
            </div>
            {!editable && <p className="mt-2 text-[11px] text-muted">Viewers can see flag state but cannot change it.</p>}
          </section>

          <section>
            <div className="flex items-center justify-between">
              <h3 className="text-shell text-[10px] font-semibold uppercase tracking-widest text-muted">Assigned services</h3>
              <span className="text-shell text-[11px] text-muted">
                {migration.runtime}/{migration.total} on runtime reads
              </span>
            </div>
            <div className="mt-3 space-y-2">
              {flag.services.map((binding) => (
                <BindingCard
                  key={binding.serviceId}
                  flag={flag}
                  binding={binding}
                  editable={editable}
                  onChange={(patch) => void save(updateBinding(flag.key, binding.serviceId, patch))}
                />
              ))}
            </div>
          </section>

          <RetireFlagPanel flag={flag} onRetired={onClose} />

          <section>
            <h3 className="text-shell text-[10px] font-semibold uppercase tracking-widest text-muted">Recent history</h3>
            <div className="mt-3 space-y-2.5 border-l border-line pl-4">
              {history.length === 0 && <p className="text-xs text-muted">No changes recorded yet.</p>}
              {history.map((entry) => (
                <div key={entry.id} className="relative">
                  <span className="absolute -left-[18.5px] top-1.5 h-1.5 w-1.5 rounded-full bg-neutral-dot" />
                  <p className="text-shell text-xs text-ink-2">
                    <span className="font-medium text-ink">{entry.actor}</span> {actionLabel(entry.action)}
                    {entry.environment ? ` · ${entry.environment}` : ""}
                  </p>
                  <p className="text-shell text-[10px] text-muted">{new Date(entry.timestamp).toLocaleString()}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </motion.aside>
    </AnimatePresence>
  );
}
