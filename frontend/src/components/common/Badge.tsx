import type { ReactNode } from "react";
import clsx from "clsx";

type Tone = "amber" | "on" | "off" | "warn" | "critical" | "info" | "neutral";

const TONE_CLASSES: Record<Tone, string> = {
  amber: "border-waiting-line text-waiting bg-waiting-bg",
  on: "border-ok-line text-ok bg-ok-bg",
  off: "border-neutral-line text-muted bg-neutral-bg",
  warn: "border-waiting-line text-waiting bg-waiting-bg",
  critical: "border-problem-line text-problem bg-problem-bg",
  info: "border-progress-line text-progress bg-progress-bg",
  neutral: "border-neutral-line text-ink-2 bg-neutral-bg",
};

export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={clsx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-shell text-[10px] font-medium uppercase tracking-wider leading-none",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
