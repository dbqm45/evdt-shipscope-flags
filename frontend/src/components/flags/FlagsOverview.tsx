import type { ReactNode } from "react";
import { useStore } from "../../state/useStore";
import { RECENT_AUDIT } from "../../api/client";
import { changesToday, consumers, pastReview, plural, timeAgo } from "../../lib/flagsOverview";
import { SuiteIcon } from "../common/suiteIcons";
import type { PillState } from "../common/StatusPill";

function Stat({ label, value, note, state }: { label: string; value: string; note: ReactNode; state: PillState }) {
  return (
    <div className="dis-card relative m-0 rounded-xl bg-frame p-5">
      <span aria-hidden="true" className={`dis-attn__icon dis-attn__icon--${state} absolute right-[18px] top-[18px] h-[42px] w-[42px] rounded-md`}>
        <SuiteIcon name={state} />
      </span>
      <div className="dis-stat">
        <span className="dis-stat__label text-sm">{label}</span>
        <span className="text-[30px] font-semibold leading-tight tracking-tight">{value}</span>
        <span className="dis-stat__note">{note}</span>
      </div>
    </div>
  );
}

/** The canvas's three cards under the table, from data the dashboard already holds. */
export function FlagsOverview() {
  const { flags, services, auditLog } = useStore();
  const readers = consumers(services);
  const review = pastReview(flags);
  const today = changesToday(auditLog, RECENT_AUDIT);
  return (
    <section aria-label="Overview" className="dis-cards m-0">
      <Stat
        label="Consumers reading flags"
        value={plural(readers.count, "service")}
        note={readers.lastCheckInAt ? `last check-in ${timeAgo(readers.lastCheckInAt)}` : "no service has read its flags yet"}
        state={readers.count > 0 ? "ok" : "neutral"}
      />
      <Stat
        label="Past review date"
        value={plural(review.count, "flag")}
        note={review.count > 0 ? `oldest: ${plural(review.oldestDays, "day")}` : "every review date is ahead"}
        state={review.count > 0 ? "waiting" : "ok"}
      />
      <Stat label="Changes today" value={`${today.count}${today.atLeast ? "+" : ""}`} note="every change is in the audit log" state="progress" />
    </section>
  );
}
