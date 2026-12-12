import { useEffect, useState } from "react";
import clsx from "clsx";
import { useAuditLog } from "../lib/useAuditLog";
import { Badge } from "../components/common/Badge";
import { IconSearch } from "../components/icons";
import { AUDIT_ACTIONS, type AuditAction } from "../types";

const ACTION_TONE: Record<AuditAction, "on" | "off" | "warn" | "critical" | "info" | "neutral" | "amber"> = {
  "flag-created": "amber",
  "env-enabled": "on",
  "env-disabled": "neutral",
  "promotion-blocked": "critical",
  "service-assigned": "info",
  "service-registered": "info",
  "credential-rotated": "warn",
  "binding-updated": "info",
  "flag-retired": "neutral",
  "flag-updated": "neutral",
  "notification-failed": "critical",
  "audit-log-pruned": "neutral",
  "settings-updated": "warn",
  "break-glass-login": "critical",
  "break-glass-failed": "critical",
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
        <h1 className="text-xl font-semibold tracking-tight text-ink">Audit log</h1>
        <p className="mt-1 text-sm text-muted">Every flag and service change — who, when, what.</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-72">
          <IconSearch width={14} height={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search actor, flag, service…"
            className="text-shell w-full rounded-md border border-line bg-card py-2 pl-8 pr-3 text-sm text-ink outline-none placeholder:text-muted focus:border-violet"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setActionFilter("all")}
            className={clsx(
              "text-shell rounded-md border px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-wide transition-colors",
              actionFilter === "all" ? "border-ink bg-ink text-card" : "border-line text-muted hover:text-ink-2",
            )}
          >
            All
          </button>
          {AUDIT_ACTIONS.map((a) => (
            <button
              key={a}
              onClick={() => setActionFilter(a)}
              className={clsx(
                "text-shell rounded-md border px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-wide transition-colors",
                actionFilter === a ? "border-ink bg-ink text-card" : "border-line text-muted hover:text-ink-2",
              )}
            >
              {actionLabel(a)}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-card shadow-panel">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line bg-hover/60 text-left">
              <th className="text-shell px-4 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-muted">When</th>
              <th className="text-shell px-4 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-muted">Actor</th>
              <th className="text-shell px-4 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-muted">Action</th>
              <th className="text-shell px-4 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-muted">Subject</th>
              <th className="text-shell px-4 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-muted">Change</th>
              <th className="text-shell px-4 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-muted">Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {filtered.map((e) => (
              <tr key={e.id} className="hover:bg-hover/30">
                <td className="text-shell whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                  {new Date(e.timestamp).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </td>
                <td className="text-shell px-4 py-2.5 text-xs text-ink-2">{e.actor}</td>
                <td className="px-4 py-2.5">
                  <Badge tone={ACTION_TONE[e.action]}>{actionLabel(e.action)}</Badge>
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
        <button
          onClick={loadMore}
          disabled={loading}
          className="text-shell rounded-md border border-line px-3.5 py-2 text-xs font-semibold text-ink-2 hover:text-ink disabled:opacity-40"
        >
          {loading ? "Loading…" : "Load older entries"}
        </button>
      )}
    </div>
  );
}
