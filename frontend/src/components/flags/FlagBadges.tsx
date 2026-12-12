import { StatusPill, Tag, type PillState } from "../common/StatusPill";
import { buildTimeIssues, daysFullyOn, driftRisks, isReviewOverdue, isStaleCandidate, LIFECYCLE_LABEL, lifecycleStage } from "../../lib/businessLogic";
import { sentence } from "../../lib/text";
import { useStore } from "../../state/useStore";
import type { Flag, Service } from "../../types";

/** release / feature: a type, so a Tag, not a state. */
export function TypeBadge({ type }: { type: Flag["type"] }) {
  return <Tag>{type}</Tag>;
}

export function StaleBadge({ flag }: { flag: Flag }) {
  const { staleThresholdDays } = useStore();
  if (!isStaleCandidate(flag, staleThresholdDays)) return null;
  return <StatusPill state="problem">Candidate for removal · {daysFullyOn(flag)}d</StatusPill>;
}

export function BuildTimeBadge({ flag }: { flag: Flag }) {
  const mismatches = buildTimeIssues(flag).filter((i) => i.kind === "mismatch");
  if (mismatches.length === 0) return null;
  return (
    <StatusPill state="waiting" title="A service has a build-time value that differs from the runtime state">
      Build-time ≠ runtime
    </StatusPill>
  );
}

/** The lifecycle stage as a state: new nothing yet, testing in progress, live done, cleanup a problem to act on. */
const STAGE_STATE = { new: "neutral", testing: "progress", live: "ok", cleanup: "problem" } as const satisfies Record<string, PillState>;

export function LifecycleBadge({ flag }: { flag: Flag }) {
  const { staleThresholdDays } = useStore();
  const stage = lifecycleStage(flag, staleThresholdDays);
  return <StatusPill state={STAGE_STATE[stage]}>{sentence(LIFECYCLE_LABEL[stage])}</StatusPill>;
}

export function ReviewBadge({ flag }: { flag: Flag }) {
  if (!isReviewOverdue(flag)) return null;
  return (
    <StatusPill state="waiting" title={`Review was due ${flag.reviewBy}`}>
      Review overdue
    </StatusPill>
  );
}

/** Services that may currently disagree with the flag (Rule 6). */
export function DriftBadge({ flag, services }: { flag: Flag; services: Service[] }) {
  const risks = driftRisks(flag, services);
  if (risks.length === 0) return null;
  const serviceCount = new Set(risks.map((r) => r.serviceId)).size;
  return (
    <StatusPill state="problem" title="A service may still use a different value than the flag: open the flag for details">
      Drift · {serviceCount} {serviceCount === 1 ? "service" : "services"}
    </StatusPill>
  );
}
