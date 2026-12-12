import clsx from "clsx";

export function Toggle({
  label,
  checked,
  disabled,
  tone = "on",
  onClick,
}: {
  /** What the switch turns on or off; a switch has no text of its own. */
  label: string;
  checked: boolean;
  disabled?: boolean;
  tone?: "on" | "warn";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        "relative h-5 w-9 shrink-0 rounded-full border transition-colors",
        disabled && "cursor-not-allowed opacity-40",
        checked ? (tone === "warn" ? "border-waiting-line bg-waiting-bg" : "border-ok-line bg-ok-bg") : "border-line bg-nav-active",
      )}
    >
      <span
        className={clsx(
          "absolute left-0 top-0.5 h-3.5 w-3.5 rounded-full shadow-sm transition-transform",
          checked ? "translate-x-[18px]" : "translate-x-[2px]",
          checked ? (tone === "warn" ? "bg-waiting" : "bg-ok") : "bg-muted",
        )}
      />
    </button>
  );
}
