import clsx from "clsx";
import { useStore } from "../../state/useStore";
import { ROLE_LABEL } from "../../lib/permissions";
import type { Role } from "../../types";

const ROLES: Role[] = ["viewer", "editor", "admin"];

/** Demo mode only: which role the dashboard shows. */
export function RoleSwitcher() {
  const { role, setRole } = useStore();

  return (
    <div role="group" aria-label="Viewing as" className="flex items-center gap-2">
      <span className="dis-hint hidden sm:inline">Viewing as</span>
      {ROLES.map((r) => (
        <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)} className={clsx("dis-tab h-9", role === r && "is-active")}>
          {ROLE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}
