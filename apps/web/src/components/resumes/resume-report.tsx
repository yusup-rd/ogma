"use client";

import { useState } from "react";
import {
  LuCircleCheck,
  LuCircleAlert,
  LuInfo,
  LuMinus,
  LuArrowUpRight,
  LuChevronDown,
} from "react-icons/lu";
import {
  ratingAnchors,
  type EvidenceAnchor,
  type ReportDiagnostic,
  type ResumeReport,
} from "@ogma/contracts/resume-report";
import { formatPercent } from "@/lib/formatUtil";

interface ResumeReportViewProps {
  report: ResumeReport;
  stale: boolean;
  onLocate: (anchor: EvidenceAnchor) => void;
}
const stateLabels: Record<ReportDiagnostic["state"], string> = {
  good: "Good",
  "needs-attention": "Needs attention",
  advisory: "Advisory",
  "not-assessed": "Not assessed",
};
const stateIcons = {
  good: LuCircleCheck,
  "needs-attention": LuCircleAlert,
  advisory: LuInfo,
  "not-assessed": LuMinus,
};

export const ResumeReportView = ({
  report,
  stale,
  onLocate,
}: ResumeReportViewProps) => {
  const [selected, setSelected] = useState<string>();
  const priority = [...report.checks].sort(
    (a, b) =>
      Number(b.state === "needs-attention") -
      Number(a.state === "needs-attention"),
  );
  const detail =
    report.checks.find((check) => check.id === selected) ?? priority[0];
  const attention = report.checks.filter(
    (check) => check.state === "needs-attention",
  ).length;
  const skipped = report.checks.filter(
    (check) => check.state === "not-assessed",
  ).length;
  const good = report.checks.filter((check) => check.state === "good").length;
  const Icon = detail ? stateIcons[detail.state] : LuInfo;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-start gap-5 rounded-2xl border border-line bg-canvas p-5 sm:flex-row sm:items-center sm:gap-6">
        <div
          className="relative w-44 shrink-0 self-center text-center sm:self-auto"
          role="img"
          aria-label={`Ogma score: ${report.score === null ? "not assessed" : `${report.score} out of 100`}`}
        >
          <svg viewBox="0 0 180 115" className="w-full" aria-hidden="true">
            <path
              d="M 20 100 A 70 70 0 1 1 160 100"
              fill="none"
              stroke="currentColor"
              strokeWidth="10"
              strokeLinecap="round"
              className="text-line"
              pathLength="100"
            />
            <path
              d="M 20 100 A 70 70 0 1 1 160 100"
              fill="none"
              stroke="currentColor"
              strokeWidth="10"
              strokeLinecap="round"
              className="text-accent"
              pathLength="100"
              strokeDasharray={`${report.score ?? 0} 100`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-end gap-0.5 pb-2">
            <span className="text-4xl font-semibold tracking-tight tabular-nums">
              {report.score ?? "—"}
              <span className="text-sm font-normal text-muted"> /100</span>
            </span>
            <span className="text-xs font-semibold text-muted">
              Your Ogma estimate
            </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h3 className="text-lg font-semibold">
            {attention
              ? "A clearer path to your next draft"
              : "Your completed resume review"}
          </h3>
          <p className="text-sm text-muted">
            {attention} need attention · {good} good · {skipped} not assessed
          </p>
          <p className="text-xs leading-relaxed text-muted">
            {["complete", "partial"].includes(report.ai.status)
              ? "Includes optional language analysis."
              : "Deterministic checks only; unavailable language checks are excluded."}{" "}
            This is an estimate of this export and its content, not an
            employer’s ATS score.
          </p>
          {report.ai.requested && (
            <p className="text-xs leading-relaxed text-muted">
              {report.ai.message}
            </p>
          )}
        </div>
      </div>
      <p
        role="status"
        className={`rounded-lg px-3 py-2 text-sm ${stale ? "bg-accent-soft text-accent" : "text-muted"}`}
      >
        {stale
          ? "Previous report · the draft or analysis engine has changed. Run again before relying on this score."
          : "Checked this saved draft."}{" "}
        {report.format.toUpperCase()} · Revision {report.draftRevision} · Rubric{" "}
        {report.rubricVersion}
      </p>
      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
        <nav
          aria-label="Report categories"
          className="flex min-w-0 flex-col gap-2"
        >
          {report.categories.map((category) => {
            const checks = priority.filter(
              (check) => check.category === category.id,
            );
            const issues = checks.filter(
              (check) => check.state === "needs-attention",
            ).length;
            return (
              <details
                key={category.id}
                open
                className="group rounded-xl border border-line bg-paper"
              >
                <summary className="flex min-h-12 items-center justify-between gap-3 rounded-xl p-3 text-sm font-semibold active:bg-accent-soft">
                  <span className="flex items-center gap-2">
                    <LuChevronDown
                      aria-hidden="true"
                      className="size-3 shrink-0 group-open:rotate-180"
                    />
                    {category.label}
                  </span>
                  <span className="text-accent tabular-nums">
                    {category.score === null
                      ? "—"
                      : formatPercent(category.score / 100)}
                  </span>
                </summary>
                <div className="flex flex-col gap-1 border-t border-line p-2">
                  <p className="px-2 py-1 text-xs text-muted">
                    {category.assessed}/{category.total} assessed ·{" "}
                    {issues
                      ? `${issues} need attention`
                      : category.assessed
                        ? "No issues found in assessed checks"
                        : "No checks assessed"}
                  </p>
                  {checks.map((check) => {
                    const StatusIcon = stateIcons[check.state];
                    return (
                      <button
                        key={check.id}
                        type="button"
                        aria-current={
                          detail?.id === check.id ? "true" : undefined
                        }
                        onClick={() => {
                          setSelected(check.id);
                          document
                            .getElementById(`report-detail-${report.id}`)
                            ?.focus();
                        }}
                        className="flex min-h-11 items-start gap-2 rounded-lg p-2 text-left text-xs hover:bg-canvas active:bg-accent-soft aria-current:bg-accent-soft aria-current:text-accent"
                      >
                        <StatusIcon
                          aria-hidden="true"
                          className="mt-0.5 size-4 shrink-0"
                        />
                        <span className="flex min-w-0 flex-col gap-1">
                          <span className="font-medium">{check.label}</span>
                          {check.source === "ai" && check.evidence[0] && (
                            <span className="line-clamp-2 text-muted">
                              {check.evidence[0].excerpt}
                            </span>
                          )}
                          <span className="text-muted">
                            {stateLabels[check.state]}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </details>
            );
          })}
        </nav>
        <div className="flex min-w-0 flex-col gap-4">
          {detail && (
            <article
              id={`report-detail-${report.id}`}
              tabIndex={-1}
              className="flex flex-col gap-5 rounded-2xl border border-line bg-paper p-5 lg:sticky lg:top-20"
            >
              <div className="flex flex-col gap-3">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-accent">
                  <Icon className="size-4" aria-hidden="true" />
                  {stateLabels[detail.state]}
                </span>
                <h3 className="text-xl font-semibold tracking-tight">
                  {detail.label}
                </h3>
                <p className="text-sm leading-relaxed">{detail.reason}</p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-muted">
                <span className="rounded-md bg-canvas px-2 py-1">
                  {detail.source === "ai"
                    ? "Language analysis"
                    : "Measured check"}
                </span>
                <span className="rounded-md bg-canvas px-2 py-1">
                  {detail.rating === null
                    ? "Excluded from score"
                    : `${detail.rating}/5 · ${ratingAnchors[detail.rating]}`}
                </span>
                <span className="rounded-md bg-canvas px-2 py-1">
                  Confidence {formatPercent(detail.confidence)}
                  {detail.source === "ai" ? " · model estimate" : ""}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                <h4 className="text-sm font-semibold">Evidence</h4>
                {detail.evidence.length ? (
                  detail.evidence.map((anchor, index) => (
                    <div
                      key={`${anchor.field}-${index}`}
                      className="flex flex-col gap-2 rounded-xl border border-line bg-canvas p-3"
                    >
                      <p className="text-xs font-medium text-muted">
                        {anchor.section} · {anchor.field}
                        {anchor.page ? ` · page ${anchor.page}` : ""}
                      </p>
                      <blockquote className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
                        {anchor.excerpt || "This field is empty."}
                      </blockquote>
                      {anchor.section !== "export" && (
                        <button
                          type="button"
                          disabled={stale}
                          onClick={() => onLocate(anchor)}
                          className="inline-flex min-h-10 items-center gap-1 self-start rounded-md px-2 text-xs font-semibold text-accent hover:bg-accent-soft active:bg-accent-soft disabled:opacity-50"
                        >
                          Open in{" "}
                          {anchor.section === "design" ? "Design" : "Content"}
                          <LuArrowUpRight aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted">
                    {detail.state === "not-assessed"
                      ? "No supported evidence was available. This check does not change the score."
                      : "This check measures the included document structure; see its counts above."}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2 border-t border-line pt-4">
                <h4 className="text-sm font-semibold">
                  {detail.state === "good" ? "Keep in mind" : "What to do next"}
                </h4>
                <p className="text-sm leading-relaxed text-muted">
                  {detail.action}
                </p>
              </div>
            </article>
          )}
        </div>
      </div>
      <details className="rounded-xl border border-line p-4">
        <summary className="text-sm font-semibold">
          How this score is calculated
        </summary>
        <div className="flex flex-col gap-3 pt-3 text-sm leading-relaxed text-muted">
          <p>
            Each applicable criterion is rated from 0 to 5. Category weights are
            export parsing 40%, sections and contact 20%, content evidence 25%,
            and writing and consistency 15%. We normalize over assessed weights;
            a confidence estimate below 75% is excluded.
          </p>
          <p>
            Weights and thresholds are provisional. A high score means this
            document passed most assessed Ogma checks. It does not predict
            hiring outcomes. Scores with different assessed checks are not
            directly comparable.
          </p>
          <p>{report.ai.message}</p>
          <p>
            Included skills:{" "}
            {report.skills.length
              ? report.skills.join(", ")
              : "No skills included."}{" "}
            These are extracted from the saved CV, not inferred or matched to a
            job.
          </p>
        </div>
      </details>
    </div>
  );
};
