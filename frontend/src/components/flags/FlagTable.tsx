import { ENVIRONMENTS, type Flag } from "../../types";
import { BuildTimeBadge, DriftBadge, LifecycleBadge, ReviewBadge, StaleBadge, TypeBadge } from "./FlagBadges";
import { EnvState } from "./EnvState";
import { buildTimeIssues, driftRisks, isReviewOverdue, isStaleCandidate } from "../../lib/businessLogic";
import { ENV_LABEL, serviceLabel } from "../../lib/labels";
import { useStore } from "../../state/useStore";

/** The canvas's flag table: key with what it does and who reads it, type, state per environment, lifecycle, owner. */
export function FlagTable({ flags, onSelect }: { flags: Flag[]; onSelect: (flagKey: string) => void }) {
  const { services, staleThresholdDays } = useStore();

  return (
    <div className="overflow-x-auto rounded-lg">
      <table className="dis-table m-0 min-w-[900px] text-sm">
        <thead>
          <tr>
            <th scope="col">Flag</th>
            <th scope="col">Type</th>
            {ENVIRONMENTS.map((e) => (
              <th key={e} scope="col" className="text-center">
                {ENV_LABEL[e]}
              </th>
            ))}
            <th scope="col">Lifecycle</th>
            <th scope="col">Owner</th>
          </tr>
        </thead>
        <tbody>
          {flags.map((flag) => {
            const readers = flag.services.filter((b) => !b.removedFromCode).map((b) => serviceLabel(services, b.serviceId).key);
            const flagged =
              driftRisks(flag, services).length > 0 ||
              isStaleCandidate(flag, staleThresholdDays) ||
              buildTimeIssues(flag).some((i) => i.kind === "mismatch") ||
              isReviewOverdue(flag);
            return (
              <tr key={flag.id} onClick={() => onSelect(flag.key)} className="cursor-pointer transition-colors hover:[&>td]:bg-hover">
                <td className="align-middle">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(flag.key);
                    }}
                    className="text-shell rounded-sm text-left font-medium text-ink hover:underline"
                  >
                    {flag.key}
                  </button>
                  <p className="mt-0.5 max-w-md truncate text-[13px] text-muted">{[flag.description, readers.join(", ")].filter(Boolean).join(" · ")}</p>
                  {flagged && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <DriftBadge flag={flag} services={services} />
                      <StaleBadge flag={flag} />
                      <BuildTimeBadge flag={flag} />
                      <ReviewBadge flag={flag} />
                    </div>
                  )}
                  {(flag.tags?.length || flag.dependsOn) && (
                    <p className="text-shell mt-1 text-[11px] text-muted">
                      {(flag.tags ?? []).map((t) => `#${t}`).join(" ")}
                      {flag.tags?.length && flag.dependsOn ? " · " : ""}
                      {flag.dependsOn && `requires ${flag.dependsOn}`}
                    </p>
                  )}
                </td>
                <td className="align-middle">
                  <TypeBadge type={flag.type} />
                </td>
                {ENVIRONMENTS.map((e) => (
                  <td key={e} className="text-center align-middle">
                    <EnvState env={e} state={flag.environments[e]} />
                  </td>
                ))}
                <td className="align-middle">
                  <LifecycleBadge flag={flag} />
                </td>
                <td className="align-middle text-ink-2">{flag.owner ?? <span className="text-muted">—</span>}</td>
              </tr>
            );
          })}
          {flags.length === 0 && (
            <tr>
              <td colSpan={7} className="py-10 text-center text-sm text-muted">
                No flags match your filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
