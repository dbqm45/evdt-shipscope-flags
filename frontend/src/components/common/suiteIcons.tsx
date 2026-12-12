import { SUITE_ICONS, type SuiteIconName } from "./suiteIconShapes";

/** One of the suite's icons, decorative (aria-hidden): the word next to it says what it means. */
export function SuiteIcon({ name, size = 20 }: { name: SuiteIconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {SUITE_ICONS[name].map(([tag, attrs], i) => (tag === "path" ? <path key={i} {...attrs} /> : <circle key={i} {...attrs} />))}
    </svg>
  );
}
