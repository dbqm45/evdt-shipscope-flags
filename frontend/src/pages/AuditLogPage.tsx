import { useEffect, useState } from "react";
import clsx from "clsx";
import { useAuditLog } from "../lib/useAuditLog";
import { StatusPill, type PillState } from "../components/common/StatusPill";
import { sentence } from "../lib/text";
import { IconSearch } from "../components/icons";
import { AUDIT_ACTIONS, type AuditAction } from "../types";

/** Each action as a state: blocked or failed is a problem, a change to check is waiting, a new or changed link is in progress. */
const ACTION_STATE: Record<AuditAction, PillState> = {
  "flag-created": "progress",
  "env-enabled": "ok",
  "env-disabled": "neutral",
  "promotion-blocked": "problem",
  "service-assigned": "progress",
  "service-registered": "progress",
  "credential-rotated": "waiting",
  "binding-updated": "progress",
  "flag-retired": "neutral",
  "flag-updated": "neutral",
  "notification-failed": "problem",
  "audit-log-pruned": "neutral",
  "settings-updated": "waiting",
  "break-glass-login": "problem",
  "break-glass-failed": "problem",
};

function actionLabel(action: AuditAction): string {
  return action.replace(/-/g, " ");
}

/** Typing waits this long before the server is asked again. */
const SEARCH_DELAY_MS = 300;

export function AuditLogPage() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState<AuditAction | "all">("all");

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const {
    entries: filtered,
    hasMore,
    loading,
    error,
    loadMore,
  } = useAuditLog({ q: search || undefined, action: actionFilter === "all" ? undefined : actionFilter });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="dis-h1">Audit log</h1>
        <p className="dis-lead mb-0">Every flag and service change — who, when, what.</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-72">
          <IconSearch width={14} height={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search actor, flag, service…" className="dis-input w-full pl-8" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button onClick={() => setActionFilter("all")} className={clsx("dis-tab h-9", actionFilter === "all" && "is-active")}>
            All
          </button>
          {AUDIT_ACTIONS.map((a) => (
            <button key={a} onClick={() => setActionFilter(a)} className={clsx("dis-tab h-9", actionFilter === a && "is-active")}>
              {actionLabel(a)}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-line bg-card shadow-panel">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line bg-hover/60 text-left">
              <th className="px-4 py-2.5 text-left text-[13px] font-medium text-ink-2">When</th>
              <th className="px-4 py-2.5 text-left text-[13px] font-medium text-ink-2">Actor</th>
              <th className="px-4 py-2.5 text-left text-[13px] font-medium text-ink-2">Action</th>
              <th className="px-4 py-2.5 text-left text-[13px] font-medium text-ink-2">Subject</th>
              <th className="px-4 py-2.5 text-left text-[13px] font-medium text-ink-2">Change</th>
              <th className="px-4 py-2.5 text-left text-[13px] font-medium text-ink-2">Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {filtered.map((e) => (
              <tr key={e.id} className="hover:bg-hover/30">
                <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                  {new Date(e.timestamp).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </td>
                <td className="px-4 py-2.5 text-xs text-ink-2">{e.actor}</td>
                <td className="px-4 py-2.5">
                  <StatusPill state={ACTION_STATE[e.action]}>{sentence(actionLabel(e.action))}</StatusPill>
                </td>
                <td className="text-shell px-4 py-2.5 text-xs text-ink-2">
                  {e.flagKey ?? e.serviceKey ?? "—"}
                  {e.environment && <span className="text-muted"> · {e.environment}</span>}
                </td>
                <td className="text-shell px-4 py-2.5 text-xs text-muted">
                  {e.from && e.to ? (
                    <span>
                      {e.from} <span className="text-muted">→</span> {e.to}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="max-w-xs px-4 py-2.5 text-xs text-muted">{e.note ?? ""}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-muted">
                  {loading ? "Loading…" : "No matching entries."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {error && (
        <p role="alert" className="text-xs text-problem">
          Could not load the audit log: {error}
        </p>
      )}
      {hasMore && (
        <button onClick={loadMore} disabled={loading} className="dis-btn disabled:cursor-not-allowed disabled:opacity-40">
          {loading ? "Loading…" : "Load older entries"}
        </button>
      )}
    </div>
  );
}
