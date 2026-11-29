import type { ReportDiagnostic } from "@ogma/contracts/resume-report";
import type { ReactNode } from "react";
import { Disclosure } from "@/components/ui/disclosure";
import {
  diagnosticLabel,
  stateColors,
  stateSurfaces,
  stateIcons,
} from "./resume-report-status";

interface ReportFindingListProps {
  checks: ReportDiagnostic[];
  selectedId?: string;
  onSelect: (id: string) => void;
}
interface ReportEntryGroupProps {
  label: string;
  checks: ReportDiagnostic[];
  children: ReactNode;
}

const ReportEntryGroup = ({
  label,
  checks,
  children,
}: ReportEntryGroupProps) => {
  if (!label) return <div className="flex flex-col gap-2">{children}</div>;
  const attention = checks.filter(
    (check) => check.state === "needs-attention",
  ).length;
  const skipped = checks.filter((check) => check.rating === null).length;
  return (
    <Disclosure
      title={label}
      defaultOpen={Boolean(attention || skipped)}
      contentClassName="flex flex-col gap-2 p-2"
      trailing={
        <span
          className={`text-xs ${attention ? "text-warning" : skipped ? "text-status-muted" : "text-success"}`}
        >
          {attention
            ? `${attention} to improve`
            : skipped
              ? `${skipped} not assessed`
              : "Good"}
        </span>
      }
    >
      {children}
    </Disclosure>
  );
};

export const ReportFindingList = ({
  checks,
  selectedId,
  onSelect,
}: ReportFindingListProps) => {
  const entries = new Map<
    string,
    { label: string; checks: ReportDiagnostic[] }
  >();
  for (const check of checks) {
    const anchor = check.evidence[0];
    const key = check.entryLabel
      ? JSON.stringify([anchor?.section, anchor?.entryId, anchor?.field])
      : "";
    const existing = entries.get(key) ?? {
      label: check.entryLabel ?? "",
      checks: [],
    };
    existing.checks.push(check);
    entries.set(key, existing);
  }
  return (
    <div className="flex flex-col gap-4">
      {[...entries].map(([entryKey, entry]) => {
        const entryLabel = entry.label;
        const entryChecks = entry.checks;
        const units = new Map<string, ReportDiagnostic[]>();
        for (const check of entryChecks) {
          const key = check.reviewUnitId ?? check.id;
          const existing = units.get(key) ?? [];
          existing.push(check);
          units.set(key, existing);
        }
        return (
          <ReportEntryGroup
            key={entryKey}
            label={entryLabel}
            checks={entryChecks}
          >
            {[...units].map(([id, unitChecks]) => {
              const first = unitChecks[0];
              return (
                <div
                  key={id}
                  className="flex flex-col gap-1 rounded-lg border border-line p-2"
                >
                  {first.unitLabel && (
                    <p className="text-xs font-semibold text-muted">
                      {first.unitLabel}
                    </p>
                  )}
                  {first.source === "ai" && first.evidence[0] && (
                    <p className="line-clamp-3 text-xs leading-relaxed">
                      {first.evidence[0].excerpt}
                    </p>
                  )}
                  {unitChecks.map((check) => {
                    const Icon = stateIcons[check.state];
                    return (
                      <button
                        key={check.id}
                        type="button"
                        aria-current={
                          selectedId === check.id ? "true" : undefined
                        }
                        onClick={() => onSelect(check.id)}
                        className={`flex min-h-11 items-center gap-2 rounded-md p-2 text-left text-xs hover:bg-canvas active:bg-accent-soft ${stateColors[check.state]} ${stateSurfaces[check.state]}`}
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="font-medium">{check.label}</span>
                          <span>
                            {check.rating !== null
                              ? `${check.rating}/5 · `
                              : ""}
                            {diagnosticLabel(check)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </ReportEntryGroup>
        );
      })}
    </div>
  );
};
