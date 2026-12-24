import { useState } from "react";
import { organizationOptions } from "../../lib/organizations";
import { ROLE_LABEL } from "../../lib/permissions";
import { useStore } from "../../state/useStore";

/**
 * The organization the signed-in person works in, and the others they may switch to (step 4 of
 * docs/plan-wielodostepnosc.md), next to the suite's app switcher. Shown only with more than one organization; the
 * server checks the choice (POST /api/session/organization) and the dashboard then starts again there.
 */
export function OrganizationSwitcher() {
  const { user, switchOrganization } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = organizationOptions(user);
  if (!options.length) return null;

  const choose = async (organization: string) => {
    if (organization === user?.organization) return;
    setBusy(true);
    setError(null);
    const result = await switchOrganization(organization);
    if (!result.ok) {
      setError(result.reason ?? "Could not switch organization.");
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <label className="flex items-center gap-2">
        <span className="dis-hint hidden sm:inline">Organization</span>
        <select
          aria-label="Organization"
          className="dis-input dis-input--sm w-auto"
          value={user?.organization ?? ""}
          disabled={busy}
          onChange={(e) => void choose(e.target.value)}
        >
          {options.map((o) => (
            <option key={o.organization} value={o.organization}>
              {o.organization} — {ROLE_LABEL[o.role]}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <span role="alert" className="text-sm text-problem">
          {error}
        </span>
      )}
    </div>
  );
}
