import clsx from "clsx";
import { NavLink } from "react-router-dom";

const NAV_ITEMS = [
  { to: "/", label: "Flags", end: true },
  { to: "/services", label: "Services" },
  { to: "/audit-log", label: "Audit log" },
  { to: "/settings", label: "Settings" },
];

export function NavTabs() {
  return (
    <nav className="inline-flex items-center gap-1 rounded-full border border-line bg-card p-1">
      {NAV_ITEMS.map(({ to, label, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            clsx("rounded-full px-5 py-2 text-sm font-semibold transition-colors", isActive ? "bg-ink text-card" : "text-muted hover:text-ink")
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
