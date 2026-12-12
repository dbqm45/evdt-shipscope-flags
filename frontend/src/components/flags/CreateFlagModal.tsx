import { useState } from "react";
import clsx from "clsx";
import { useStore } from "../../state/useStore";
import { parseTags } from "../../lib/tags";
import { Modal } from "../common/Modal";
import type { FlagType } from "../../types";

const INPUT = "dis-input mt-1.5 w-full";
const LABEL = "dis-label";

export function CreateFlagModal({ onClose, onCreated }: { onClose: () => void; onCreated: (flagKey: string) => void }) {
  const { services, flags, createFlag, currentUser } = useStore();
  const [key, setKey] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<FlagType>("release");
  const [dependsOn, setDependsOn] = useState("");
  const [owner, setOwner] = useState(currentUser);
  const [reviewBy, setReviewBy] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  function toggleService(id: string) {
    setServiceIds((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }

  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    const result = await createFlag({
      key: key.trim(),
      description: description.trim(),
      type,
      serviceIds,
      dependsOn,
      owner: owner.trim(),
      reviewBy: reviewBy || undefined,
      tags: parseTags(tagsText),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.reason ?? "Could not create flag.");
      return;
    }
    onCreated(key.trim());
  }

  return (
    <Modal title="Create flag" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="dis-label">Key</label>
          <input
            value={key}
            onChange={(e) => setKey(e.target.value.replace(/[^A-Za-z0-9._-]/g, ""))}
            placeholder="chargerBulkEditEnabled"
            className="dis-input mt-1.5 w-full"
          />
        </div>

        <div>
          <label className="dis-label">Description</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder="What does this flag gate?"
            className="mt-1.5 w-full resize-none rounded-md border border-line bg-frame px-3 py-2 text-sm text-ink outline-none placeholder:text-muted focus:border-violet focus:ring-1 focus:ring-violet/30"
          />
        </div>

        <div>
          <label className="dis-label">Type</label>
          <div className="mt-1.5 flex gap-2">
            {(["feature", "release"] as FlagType[]).map((t) => (
              <button key={t} onClick={() => setType(t)} className={clsx("dis-tab flex-1 justify-center", type === t && "is-active")}>
                {t}
              </button>
            ))}
          </div>
          {type === "release" && (
            <p className="mt-1.5 text-[11px] text-muted">Release flags left fully on for 30+ days are auto-flagged as candidates for removal.</p>
          )}
        </div>

        <div>
          <label className="dis-label">Requires flag (optional)</label>
          <select value={dependsOn} onChange={(e) => setDependsOn(e.target.value)} className="dis-input mt-1.5 w-full">
            <option value="">None</option>
            {flags.map((f) => (
              <option key={f.id} value={f.key}>
                {f.key}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-[11px] text-muted">
            Use it for deploy order, e.g. a frontend flag that requires its backend flag. It cannot be enabled in an environment until that flag is on there.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL}>Owner</label>
            <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="m.chen or team name" className={INPUT} />
          </div>
          <div>
            <label className={LABEL}>Review by (optional)</label>
            <input type="date" value={reviewBy} onChange={(e) => setReviewBy(e.target.value)} className={INPUT} />
          </div>
        </div>
        <div>
          <label className={LABEL}>Tags (comma separated)</label>
          <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="checkout, orders" className={INPUT} />
        </div>

        <div>
          <label className="dis-label">Assign to services</label>
          <div className="mt-1.5 max-h-36 space-y-1 overflow-y-auto rounded-md border border-line bg-frame p-1.5">
            {services.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 hover:bg-hover">
                <input type="checkbox" checked={serviceIds.includes(s.id)} onChange={() => toggleService(s.id)} className="h-3.5 w-3.5 accent-violet" />
                <span className="text-shell text-xs text-ink-2">{s.key}</span>
              </label>
            ))}
          </div>
        </div>

        {error && <p className="text-xs text-problem">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="dis-btn dis-btn--ghost">
            Cancel
          </button>
          <button
            onClick={() => void submit()}
            disabled={!key.trim() || busy}
            className="dis-btn dis-btn--primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            Create flag
          </button>
        </div>
      </div>
    </Modal>
  );
}
