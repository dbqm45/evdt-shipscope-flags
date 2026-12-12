import { useStore } from "../../state/useStore";
import { topAttention } from "../../lib/flagsOverview";
import { SuiteIcon } from "../common/suiteIcons";

/**
 * The one thing to look at first (the attention ranking's top flag), as the canvas's banner: drift is a problem, the
 * rest waits. The button opens the flag, where every change still goes through the rules.
 */
export function AttentionBanner({ onOpen }: { onOpen: (flagKey: string) => void }) {
  const { flags, services, staleThresholdDays } = useStore();
  const top = topAttention(flags, services, staleThresholdDays);
  if (!top) return null;
  const state = top.item.weight >= 3 ? "problem" : "waiting";
  return (
    <section aria-label="Needs attention" className={`dis-banner dis-banner--${state} m-0`}>
      <span className={`dis-attn__icon dis-attn__icon--${state} bg-card`}>
        <SuiteIcon name={state} />
      </span>
      <div className="dis-banner__text">
        <p className="dis-banner__title m-0">
          <span className="text-shell">{top.flag.key}</span> needs attention
        </p>
        <p className="m-0 text-ink-2">
          {top.item.reason}
          {top.others > 0 && ` ${top.others === 1 ? "1 more flag needs" : `${top.others} more flags need`} attention.`}
        </p>
      </div>
      <button type="button" onClick={() => onOpen(top.flag.key)} className="dis-btn dis-btn--sm rounded-full border-0">
        Open flag
      </button>
    </section>
  );
}
