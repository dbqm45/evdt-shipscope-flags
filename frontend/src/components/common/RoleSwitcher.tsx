import clsx from "clsx";
import { useStore } from "../../state/useStore";
import { ROLE_LABEL } from "../../lib/permissions";
import type { Role } from "../../types";

const ROLES: Role[] = ["viewer", "editor", "admin"];

export function RoleSwitcher() {
  const { role, setRole } = useStore();

  return (
    <div className="flex items-center gap-2.5">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Viewing as</span>
      <div className="flex items-center gap-0.5 rounded-full border border-line bg-card p-1">
        {ROLES.map((r) => (
          <button
            key={r}
            onClick={() => setRole(r)}
            className={clsx(
              "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
              role === r ? "bg-ink text-card" : "text-muted hover:text-ink",
            )}
          >
            {ROLE_LABEL[r]}
          </button>
        ))}
      </div>
    </div>
  );
}
