import { useState } from "react";
import { useStore } from "../state/useStore";
import { Tag } from "../components/common/StatusPill";
import { RULE_EFFECT_LABEL, RULES } from "../lib/rulesCatalog";

/** The stale threshold of rule 1 (PRD FR-006), the one rule setting: Admins only; every change is in the audit log. */
function StaleThresholdSection() {
  const { role, staleThresholdDays, setStaleThreshold } = useStore();
  // What the Admin typed; null shows the stored value.
  const [draft, setDraft] = useState<string | null>(null);
  const days = draft ?? String(staleThresholdDays);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const isAdmin = role === "admin";

  async function save() {
    setBusy(true);
    const result = await setStaleThreshold(Number(days));
    setBusy(false);
    if (result.ok) setDraft(null);
    setMessage(result.ok ? { tone: "ok", text: "Saved." } : { tone: "error", text: `Not saved: ${result.reason ?? "unknown error"}` });
  }

  return (
    <section aria-labelledby="threshold-title" className="max-w-2xl space-y-4 rounded-lg border border-line bg-card p-6">
      <div>
        <h2 id="threshold-title" className="text-sm font-semibold text-ink">
          Removal candidates
        </h2>
        <p className="mt-1 text-xs text-muted">
          A release flag that has been ON in every environment for longer than this is marked “candidate for removal” and listed under “to clean up”.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-xs text-ink-2">
          After
          <input
            type="number"
            min={1}
            max={365}
            value={days}
            disabled={!isAdmin || busy}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Stale threshold in days"
            className="dis-input w-20 disabled:opacity-60"
          />
          days
        </label>
        <button
          onClick={() => void save()}
          disabled={!isAdmin || busy || days === String(staleThresholdDays)}
          className="dis-btn dis-btn--primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          Save
        </button>
        {message && <span className={message.tone === "ok" ? "text-xs text-ok" : "text-xs text-problem"}>{message.text}</span>}
      </div>
      {!isAdmin && <p className="text-xs text-muted">Only Admins can change it.</p>}
    </section>
  );
}

/** The rules the dashboard and the API both enforce (rulesCatalog.ts, from packages/shared/src/rules.ts); read only. */
function EnforcedRules() {
  return (
    <section aria-labelledby="enforced-title" className="max-w-2xl space-y-3">
      <div>
        <h2 id="enforced-title" className="text-sm font-semibold text-ink">
          What is enforced
        </h2>
        <p className="mt-1 text-xs text-muted">
          The same rules apply here and in the API, so a change made outside this screen is refused for the same reason.
        </p>
      </div>
      <ol className="space-y-2">
        {RULES.map((r) => (
          <li key={r.rule} className="rounded-lg border border-line bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">{r.title}</h3>
              <Tag>{RULE_EFFECT_LABEL[r.effect]}</Tag>
            </div>
            <p className="mt-1 text-xs text-ink-2">{r.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function RulesPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="dis-h1">Rules</h1>
        <p className="dis-lead mb-0">What a flag change has to respect, and when a flag is ready to be removed.</p>
      </div>
      <StaleThresholdSection />
      <EnforcedRules />
    </div>
  );
}
