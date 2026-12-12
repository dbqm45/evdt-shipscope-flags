import { useMemo, useState } from "react";
import clsx from "clsx";
import { useStore } from "../state/useStore";
import { canEditFlags } from "../lib/permissions";
import { FlagTable } from "../components/flags/FlagTable";
import { ServiceMatrix } from "../components/flags/ServiceMatrix";
import { FlagDrawer } from "../components/flags/FlagDrawer";
import { CreateFlagModal } from "../components/flags/CreateFlagModal";
import { FlagsOverview } from "../components/flags/FlagsOverview";
import { AttentionBanner } from "../components/flags/AttentionBanner";
import { useSelectedFlag } from "../lib/useSelectedFlag";
import { IconPlus, IconSearch } from "../components/icons";
import { byAttention, lifecycleStage, LIFECYCLE_LABEL } from "../lib/businessLogic";
import { flagsSummary, plural } from "../lib/flagsOverview";
import { sentence } from "../lib/text";
import type { LifecycleStage } from "../types";

/** The canvas's quick filters: every flag, one type, or the ones to clean up. */
const QUICK_FILTERS = [
  { label: "All flags", value: "all" },
  { label: "Release", value: "release" },
  { label: "Feature", value: "feature" },
  { label: "To clean up", value: "cleanup" },
] as const;
type QuickFilter = (typeof QUICK_FILTERS)[number]["value"];

/** A select with its name written next to it. */
function LabelledSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2">
      <span className="dis-hint">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="dis-input dis-input--sm text-sm">
        {children}
      </select>
    </label>
  );
}

export function DashboardPage() {
  const { flags, services, role, staleThresholdDays } = useStore();
  const { selectedFlag, select } = useSelectedFlag();
  const [query, setQuery] = useState("");
  const [quick, setQuick] = useState<QuickFilter>("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const [stageFilter, setStageFilter] = useState<LifecycleStage | "all">("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [sort, setSort] = useState<"attention" | "newest">("attention");
  const [view, setView] = useState<"flags" | "services">("flags");
  const allTags = useMemo(() => [...new Set(flags.flatMap((f) => f.tags ?? []))].sort(), [flags]);
  const summary = flagsSummary(flags, staleThresholdDays);
  const editable = canEditFlags(role);

  const filtered = useMemo(() => {
    const matching = flags.filter((f) => {
      if ((quick === "release" || quick === "feature") && f.type !== quick) return false;
      if (quick === "cleanup" && lifecycleStage(f, staleThresholdDays) !== "cleanup") return false;
      if (serviceFilter !== "all" && !f.services.some((b) => b.serviceId === serviceFilter)) return false;
      if (stageFilter !== "all" && lifecycleStage(f, staleThresholdDays) !== stageFilter) return false;
      if (tagFilter !== "all" && !(f.tags ?? []).includes(tagFilter)) return false;
      if (query && !f.key.toLowerCase().includes(query.toLowerCase()) && !f.description.toLowerCase().includes(query.toLowerCase())) return false;
      return true;
    });
    return sort === "attention" ? byAttention(matching, services, staleThresholdDays) : matching;
  }, [flags, services, query, quick, serviceFilter, stageFilter, tagFilter, sort, staleThresholdDays]);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {editable && (
            <>
              <button
                type="button"
                aria-label="New flag"
                title="New flag"
                onClick={() => setCreating(true)}
                className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-line bg-card text-ink shadow-panel hover:bg-hover"
              >
                <IconPlus width={20} height={20} />
              </button>
              <span aria-hidden="true" className="h-[30px] w-px bg-line" />
            </>
          )}
          <div>
            <h1 className="dis-h1 m-0">Flags</h1>
            <p className="m-0 text-ink-2">
              {summary.active} active · {summary.onInProd} on in PROD · {summary.toCleanUp} to clean up
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center">
            <span className="dis-sr">Service</span>
            <select
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className={clsx("dis-input max-w-56 text-sm", serviceFilter !== "all" && "border-violet")}
            >
              <option value="all">All services</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.key}
                </option>
              ))}
            </select>
          </label>
          <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
            {QUICK_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={quick === f.value}
                onClick={() => setQuick(f.value)}
                className={clsx("dis-tab", quick === f.value && "is-active")}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <AttentionBanner onOpen={select} />

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative w-72 max-w-full">
          <span className="dis-sr">Search flags</span>
          <IconSearch width={14} height={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search flags…"
            className="dis-input dis-input--sm w-full pl-8 text-sm"
          />
        </label>
        <div role="group" aria-label="View" className="flex gap-1.5">
          {(["flags", "services"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={clsx("dis-tab h-9", view === v && "is-active")}>
              {v === "flags" ? "By flag" : "By service"}
            </button>
          ))}
        </div>
        <LabelledSelect label="Sort" value={sort} onChange={(v) => setSort(v as "attention" | "newest")}>
          <option value="attention">Needs attention first</option>
          <option value="newest">Newest first</option>
        </LabelledSelect>
        <LabelledSelect label="Stage" value={stageFilter} onChange={(v) => setStageFilter(v as LifecycleStage | "all")}>
          <option value="all">All stages</option>
          {(Object.keys(LIFECYCLE_LABEL) as LifecycleStage[]).map((s) => (
            <option key={s} value={s}>
              {sentence(LIFECYCLE_LABEL[s])}
            </option>
          ))}
        </LabelledSelect>
        {allTags.length > 0 && (
          <LabelledSelect label="Tag" value={tagFilter} onChange={setTagFilter}>
            <option value="all">All tags</option>
            {allTags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </LabelledSelect>
        )}
        <span className="ml-auto text-sm text-muted">{plural(filtered.length, "flag")} shown</span>
      </div>

      {view === "flags" ? <FlagTable flags={filtered} onSelect={select} /> : <ServiceMatrix flags={filtered} onSelect={select} />}

      <FlagsOverview />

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
