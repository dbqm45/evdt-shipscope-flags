import type { ComponentType, SVGProps } from "react";
import { IconAuditLog, IconFlag, IconNotifications, IconRules, IconServices } from "../icons";

export const APP_NAME = "DI Release Control";

/** The pages, in the canvas's order (C2 of the suite redesign: Settings became Rules and Notifications; /settings leads to Rules). */
export const NAV_ITEMS: { to: string; label: string; end?: boolean; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { to: "/", label: "Flags", end: true, Icon: IconFlag },
  { to: "/services", label: "Services", Icon: IconServices },
  { to: "/rules", label: "Rules", Icon: IconRules },
  { to: "/audit-log", label: "Audit log", Icon: IconAuditLog },
  { to: "/notifications", label: "Notifications", Icon: IconNotifications },
];

/** The page for an address: the longest matching item, else Flags. */
export function pageFor(pathname: string) {
  return NAV_ITEMS.find((i) => i.to !== "/" && (pathname === i.to || pathname.startsWith(`${i.to}/`))) ?? NAV_ITEMS[0];
}

/** "Anna Kowalska" → "AK", "m.chen" → "MC". */
export function initialsOf(name: string): string {
  return (
    name
      .split(/[\s.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "?"
  );
}
