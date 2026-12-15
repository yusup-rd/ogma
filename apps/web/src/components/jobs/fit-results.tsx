import type { Candidate } from "@ogma/contracts/jobs";
import { Disclosure } from "@/components/ui/disclosure";
import { formatPercent } from "@/lib/formatUtil";
import { bestMatch, fitGuidance } from "@/lib/jobs/fit-guidance";

interface FitResultsProps {
  candidates: Candidate[];
  selected?: string;
}

interface FitSummaryProps {
  candidate: Candidate;
  selected: boolean;
}

export const FitSummary = ({ candidate, selected }: FitSummaryProps) => {
  const { fit, title, recommended } = candidate;
  if (!fit) return null;
  const { gap, suggestion, strength } = fitGuidance(fit);
  return (
    <div className="motion-content flex flex-col gap-2 wrap-anywhere">
      <p className="font-semibold text-accent">
        {selected
          ? "Selected CV"
          : recommended
            ? "Recommended"
            : "Best available match"}{" "}
        · {title}
      </p>
      <p className="text-xl font-semibold">
        {formatPercent(fit.score / 100)} · {fit.label}
      </p>
      {gap && (
        <div>
          <p className="font-medium">
            {gap.rating === "missing"
              ? "Required experience missing from this CV"
              : "Required experience only partly covered"}
          </p>
          <p className="text-muted">{gap.quote}</p>
        </div>
      )}
      {suggestion ? (
        <div>
          <p className="font-medium">Tailoring suggested</p>
          <p>{suggestion.improvement}</p>
        </div>
      ) : fit.suitable ? (
        <>
          {strength && <p className="text-muted">{strength.proof}</p>}
          <p>This CV is ready to use. No wording changes were suggested.</p>
        </>
      ) : (
        !gap && <p>Review the gaps before applying.</p>
      )}
      {!fit.suitable && (
        <p className="text-muted">
          Tailoring can highlight experience already in this CV. It can’t fill a
          qualification gap.
        </p>
      )}
    </div>
  );
};

export const FitResults = ({ candidates, selected }: FitResultsProps) => {
  const first = bestMatch(candidates);
  const ordered = first
    ? [first, ...candidates.filter((c) => c.id !== first.id)]
    : candidates;
  return (
    <div className="motion-content flex min-w-0 flex-col gap-2 wrap-anywhere">
      <h3 className="font-semibold">Requirement breakdown</h3>
      {candidates[0]?.fit?.unassessed?.map((requirement) => (
        <p key={requirement}>
          <strong>Required · Not assessed</strong> {requirement}
        </p>
      ))}
      {ordered.map((c) => {
        const fit = c.fit;
        if (!fit) return null;
        return (
          <Disclosure
            key={c.id}
            trailing={c.id === selected ? "Selected" : undefined}
            title={
              c.title +
              " · " +
              formatPercent(fit.score / 100) +
              " · " +
              fit.label
            }
            contentClassName="flex flex-col gap-4"
          >
            {["missing", "partial", "matched"].map((rating) => {
              const findings = fit.findings.filter((f) => f.rating === rating);
              if (!findings.length) return null;
              return (
                <div key={rating} className="flex flex-col gap-3">
                  <h4 className="font-semibold">
                    {rating === "missing"
                      ? "Missing evidence"
                      : rating === "partial"
                        ? "Partially matched"
                        : "Matched"}
                  </h4>
                  {findings.map((f) => (
                    <div key={f.quote} className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-muted">
                        {f.required ? "Required" : "Preferred"}
                      </span>
                      <strong>{f.quote}</strong>
                      {f.proof && <p>{f.proof}</p>}
                      {f.proof && f.improvement && (
                        <p className="text-accent">{f.improvement}</p>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </Disclosure>
        );
      })}
      <p className="text-xs text-muted">
        Estimated coverage of assessed requirements. Required skills count
        twice. Partial evidence earns half credit.
      </p>
    </div>
  );
};
