import { useMemo, useState } from "react";
import clsx from "clsx";
import { useStore } from "../state/useStore";
import { canEditFlags } from "../lib/permissions";
import { FlagTable } from "../components/flags/FlagTable";
import { ServiceMatrix } from "../components/flags/ServiceMatrix";
import { FlagDrawer } from "../components/flags/FlagDrawer";
import { CreateFlagModal } from "../components/flags/CreateFlagModal";
import { useSelectedFlag } from "../lib/useSelectedFlag";
import { IconPlus, IconSearch } from "../components/icons";
import { attentionScore, byAttention, lifecycleStage, LIFECYCLE_LABEL } from "../lib/businessLogic";
import type { FlagType, LifecycleStage } from "../types";

const TYPE_FILTERS: Array<{ label: string; value: FlagType | "all" }> = [
  { label: "All types", value: "all" },
  { label: "Release", value: "release" },
  { label: "Feature", value: "feature" },
];

export function DashboardPage() {
  const { flags, services, role, staleThresholdDays } = useStore();
  const { selectedFlag, select } = useSelectedFlag();
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<FlagType | "all">("all");
  const [creating, setCreating] = useState(false);
  const [stageFilter, setStageFilter] = useState<LifecycleStage | "all">("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [sort, setSort] = useState<"attention" | "newest">("attention");
  const [view, setView] = useState<"flags" | "services">("flags");
  const allTags = useMemo(() => [...new Set(flags.flatMap((f) => f.tags ?? []))].sort(), [flags]);

  const needAttention = useMemo(() => flags.filter((f) => attentionScore(f, services, staleThresholdDays) > 0).length, [flags, services, staleThresholdDays]);

  const filtered = useMemo(() => {
    const matching = flags.filter((f) => {
      if (typeFilter !== "all" && f.type !== typeFilter) return false;
      if (stageFilter !== "all" && lifecycleStage(f, staleThresholdDays) !== stageFilter) return false;
      if (tagFilter !== "all" && !(f.tags ?? []).includes(tagFilter)) return false;
      if (query && !f.key.toLowerCase().includes(query.toLowerCase()) && !f.description.toLowerCase().includes(query.toLowerCase())) return false;
      return true;
    });
    return sort === "attention" ? byAttention(matching, services, staleThresholdDays) : matching;
  }, [flags, services, query, typeFilter, stageFilter, tagFilter, sort, staleThresholdDays]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Flags</h1>
          <p className="mt-1 text-sm text-muted">Every feature and release flag: status per environment, who added it, and who changed it last.</p>
          {needAttention > 0 && (
            <p className="mt-1 text-xs text-waiting">
              {needAttention} {needAttention === 1 ? "flag needs" : "flags need"} attention{sort === "attention" && " — listed first"}.
            </p>
          )}
        </div>
        {canEditFlags(role) && (
          <button
            onClick={() => setCreating(true)}
            className="text-shell flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-2 text-xs font-semibold text-card transition-opacity hover:opacity-90"
          >
            <IconPlus width={14} height={14} />
            Create flag
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-72">
          <IconSearch width={14} height={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search flags…"
            className="text-shell w-full rounded-md border border-line bg-card py-2 pl-8 pr-3 text-sm text-ink outline-none placeholder:text-muted focus:border-violet"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div role="group" aria-label="View" className="flex rounded-md border border-line p-0.5">
            {(["flags", "services"] as const).map((v) => (
              <button
                key={v}
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={clsx(
                  "text-shell rounded-sm px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide transition-colors",
                  view === v ? "bg-ink text-card" : "text-muted hover:text-ink-2",
                )}
              >
                {v === "flags" ? "By flag" : "By service"}
              </button>
            ))}
          </div>
          <select
            aria-label="Sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as "attention" | "newest")}
            className="text-shell rounded-md border border-line bg-card px-2.5 py-1.5 text-[11px] uppercase tracking-wide text-ink-2 outline-none"
          >
            <option value="attention">Needs attention first</option>
            <option value="newest">Newest first</option>
          </select>
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as LifecycleStage | "all")}
            className="text-shell rounded-md border border-line bg-card px-2.5 py-1.5 text-[11px] uppercase tracking-wide text-ink-2 outline-none"
          >
            <option value="all">All stages</option>
            {(Object.keys(LIFECYCLE_LABEL) as LifecycleStage[]).map((s) => (
              <option key={s} value={s}>
                {LIFECYCLE_LABEL[s]}
              </option>
            ))}
          </select>
          {allTags.length > 0 && (
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="text-shell rounded-md border border-line bg-card px-2.5 py-1.5 text-[11px] uppercase tracking-wide text-ink-2 outline-none"
            >
              <option value="all">All tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          )}
          {TYPE_FILTERS.map((f) => (
            <button
              key={f.value}
              onClick={() => setTypeFilter(f.value)}
              className={clsx(
                "text-shell rounded-md border px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-wide transition-colors",
                typeFilter === f.value ? "border-ink bg-ink text-card" : "border-line text-muted hover:text-ink-2",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {view === "flags" ? <FlagTable flags={filtered} onSelect={select} /> : <ServiceMatrix flags={filtered} onSelect={select} />}

      {selectedFlag && <FlagDrawer flag={selectedFlag} onClose={() => select(null)} />}
      {creating && (
        <CreateFlagModal
          onClose={() => setCreating(false)}
          onCreated={(key) => {
            setCreating(false);
            select(key);
          }}
        />
      )}
    </div>
  );
}
