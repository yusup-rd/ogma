"use client";

import {
  diagnosticLabel,
  stateColors,
  stateIcons,
} from "./resume-report-status";
import { ReportFindingList } from "./resume-report-checks";
import { OpeningVerbFix } from "./opening-verb-fix";
import { ResumeSuggestion } from "./resume-suggestion";
import { useState } from "react";
import {
  LuCircleAlert,
  LuArrowUpRight,
  LuLightbulb,
  LuChevronRight,
} from "react-icons/lu";
import {
  ratingAnchors,
  diagnosticState,
  aiIssueMessage,
  type EvidenceAnchor,
  type ResumeReport,
} from "@ogma/contracts/resume-report";
import { Disclosure } from "@/components/ui/disclosure";
import { formatPercent } from "@/lib/formatUtil";

import type { SavedResume } from "@ogma/contracts/resume-workspace";

interface ResumeReportViewProps {
  report: ResumeReport;
  uploaded?: boolean;
  stale: boolean;
  savedRevision: number;
  onLocate: (anchor: EvidenceAnchor) => void;
  resumeId: string;
  dirty: boolean;
  locked: boolean;
  beforeRun: () => Promise<number | null>;
  onApplied: (saved: SavedResume) => void;
}
export const ResumeReportView = ({
  report,
  uploaded = false,
  stale,
  savedRevision,
  onLocate,
  resumeId,
  dirty,
  locked,
  beforeRun,
  onApplied,
}: ResumeReportViewProps) => {
  const [selected, setSelected] = useState<string>();
  const writingChecks = report.checks.filter((check) => check.source === "ai");
  const writingAssessed = writingChecks.filter(
    (check) =>
      check.rating !== null &&
      check.confidence >= 0.75 &&
      ["good", "needs-attention"].includes(check.state),
  ).length;
  const aiIncomplete =
    report.ai.requested &&
    (report.ai.status !== "complete" || writingAssessed < writingChecks.length);
  const scoreLabel = aiIncomplete
    ? writingAssessed
      ? "Partial score"
      : "Non-AI score"
    : "Score";
  const issues = report.ai.issues?.length
    ? report.ai.issues
    : [{ code: "unknown" as const }];
  const checks = report.checks.map((check) =>
    ["good", "needs-attention"].includes(check.state) && check.rating !== null
      ? { ...check, state: diagnosticState(check.rating) }
      : check,
  );
  const writingTips = checks.filter((check) => check.state === "advisory");
  const selectFinding = (id: string) => {
    setSelected(id);
    requestAnimationFrame(() => {
      const panel = document.getElementById(`report-detail-${report.id}`);
      if (panel) {
        panel.scrollTop = 0;
        panel.focus({ preventScroll: true });
        if (
          panel.getBoundingClientRect().top < 0 ||
          panel.getBoundingClientRect().top >= window.innerHeight
        )
          panel.scrollIntoView({ block: "start" });
      }
    });
  };
  const priority = [...checks].sort(
    (a, b) =>
      Number(b.state === "needs-attention") -
      Number(a.state === "needs-attention"),
  );
  const detail = checks.find((check) => check.id === selected) ?? priority[0];
  const attention = checks.filter(
    (check) => check.state === "needs-attention",
  ).length;
  const skipped = checks.filter(
    (check) => check.state === "not-assessed",
  ).length;
  const good = checks.filter((check) => check.state === "good").length;
  const unexplainedOldPartial =
    detail?.source === "ai" &&
    detail.rating === 4 &&
    report.checks.find((check) => check.id === detail.id)?.state === "good";
  const Icon = stateIcons[detail?.state ?? "advisory"];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-start gap-5 rounded-2xl border border-line bg-canvas p-5 sm:flex-row sm:items-center sm:gap-6">
        <div
          className="relative w-44 shrink-0 self-center text-center sm:self-auto"
          role="img"
          aria-label={`${scoreLabel}: ${report.score === null ? "not assessed" : `${report.score} out of 100`}`}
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
              {scoreLabel}
            </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h3 className="text-lg font-semibold">
            {aiIncomplete
              ? "AI review incomplete"
              : attention
                ? "Improve your resume"
                : "Resume Check complete"}
          </h3>
          <p className="text-sm text-muted">
            <span className="text-warning">{attention} need attention</span> ·{" "}
            <span className="text-success">{good} good</span> ·{" "}
            <span className="text-status-muted">{skipped} not assessed</span>
          </p>
          <p className="text-xs leading-relaxed text-muted">
            {aiIncomplete
              ? writingAssessed
                ? `This score includes ${writingAssessed} of ${writingChecks.length} AI writing checks and the completed non-AI checks. It is not a complete AI review.`
                : "This score covers only non-AI checks. AI writing was not assessed."
              : report.ai.requested
                ? "Includes AI writing feedback and the completed non-AI checks."
                : "This score covers the completed non-AI checks."}
          </p>
          {report.ai.requested && (
            <p className="text-xs leading-relaxed text-muted">
              AI reviewed {writingAssessed} of {writingChecks.length} writing
              checks.
            </p>
          )}
        </div>
      </div>
      {writingTips.length > 0 && (
        <section
          aria-labelledby={`writing-tips-${report.id}`}
          className="flex flex-col gap-3 rounded-2xl bg-accent-soft p-4 sm:p-5"
        >
          <div className="flex items-center gap-2">
            <LuLightbulb aria-hidden="true" className="size-5 text-accent" />
            <h3
              id={`writing-tips-${report.id}`}
              className="text-base font-semibold"
            >
              {writingTips.length} writing{" "}
              {writingTips.length === 1 ? "tip" : "tips"}
            </h3>
          </div>
          <p className="text-sm text-muted">
            Optional wording improvements. These tips don’t affect your score.
          </p>
          <ul className="flex flex-wrap gap-2">
            {writingTips.map((tip) => (
              <li key={tip.id}>
                <button
                  type="button"
                  aria-controls={`report-detail-${report.id}`}
                  aria-current={detail?.id === tip.id ? "true" : undefined}
                  onClick={() => selectFinding(tip.id)}
                  className="pressable-action inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-paper px-3 text-left text-sm font-medium hover:border-accent aria-current:border-accent"
                >
                  {tip.label}
                  <LuChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-accent"
                  />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {aiIncomplete && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-xl border border-danger/25 bg-danger-soft p-4 text-sm text-danger"
        >
          <p className="flex items-center gap-2 font-semibold">
            <LuCircleAlert aria-hidden="true" className="size-4 shrink-0" />
            AI couldn’t finish the writing review.
          </p>
          {issues.map((issue) => (
            <p key={`${issue.code}:${issue.status ?? ""}`}>
              {aiIssueMessage(issue)}
            </p>
          ))}
          <p>
            Your CV was not changed. Run Resume Check again when you’re ready.
          </p>
          {!!report.ai.batches?.length && (
            <Disclosure title="AI review details">
              <div className="flex flex-col gap-3">
                {report.ai.batches.map((batch) => (
                  <div key={batch.number} className="flex flex-col gap-1">
                    <p className="font-medium">
                      Batch {batch.number}: {batch.assessed} of {batch.total}{" "}
                      writing checks completed
                    </p>
                    {batch.issues.map((issue) => (
                      <p key={issue.code}>{aiIssueMessage(issue)}</p>
                    ))}
                  </div>
                ))}
              </div>
            </Disclosure>
          )}
        </div>
      )}
      <p
        role="status"
        className={`rounded-lg px-3 py-2 text-sm ${stale ? "bg-accent-soft text-accent" : "text-muted"}`}
      >
        {stale
          ? report.draftRevision !== savedRevision || dirty
            ? "This score is from revision " +
              report.draftRevision +
              ". You can still improve passages that match the report."
            : "This report uses an earlier checker version. Suggestions are still available for this saved resume."
          : uploaded
            ? "Checked the original uploaded file. Only supported measurements contribute to the score."
            : "Checked this saved draft."}{" "}
      </p>
      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)] lg:items-start">
        <nav
          aria-label="Report categories"
          className="flex min-w-0 flex-col gap-2 lg:max-h-[calc(100dvh-10rem)] lg:[scrollbar-width:thin] lg:overflow-y-auto lg:p-1"
        >
          {report.categories.map((category) => {
            const categoryChecks = checks.filter(
              (check) =>
                check.category === category.id && check.state !== "advisory",
            );
            const issues = categoryChecks.filter(
              (check) => check.state === "needs-attention",
            ).length;
            const units = new Set(
              categoryChecks.flatMap((check) =>
                check.reviewUnitId ? [check.reviewUnitId] : [],
              ),
            ).size;
            return (
              <Disclosure
                key={`${report.id}:${category.id}`}
                defaultOpen={category.score !== 100}
                title={category.label}
                contentClassName="p-2"
                trailing={
                  <span className="text-accent tabular-nums">
                    {category.score === null
                      ? "—"
                      : formatPercent(category.score / 100)}
                  </span>
                }
              >
                <div className="flex flex-col gap-1">
                  <p className="px-2 py-1 text-xs text-muted">
                    {units > 0 && `${units} text items · `}
                    {category.assessed}/{category.total} checks assessed ·{" "}
                    {issues
                      ? `${issues} need attention`
                      : category.assessed
                        ? "No issues found in assessed checks"
                        : "No checks assessed"}
                  </p>
                  <ReportFindingList
                    checks={categoryChecks}
                    selectedId={detail?.id}
                    onSelect={selectFinding}
                  />
                </div>
              </Disclosure>
            );
          })}
        </nav>
        <div className="flex min-w-0 flex-col gap-4">
          {detail && (
            <article
              id={`report-detail-${report.id}`}
              tabIndex={-1}
              className="flex flex-col gap-5 rounded-2xl border border-line bg-paper p-5 lg:max-h-[calc(100dvh-10rem)] lg:[scrollbar-width:thin] lg:overflow-y-auto"
            >
              <div className="flex flex-col gap-3">
                <span
                  className={`inline-flex items-center gap-2 text-xs font-semibold ${stateColors[detail.state]}`}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {diagnosticLabel(detail)}
                </span>
                <h3 className="text-xl font-semibold tracking-tight">
                  {detail.label}
                </h3>
                <p className="text-sm leading-relaxed">
                  {unexplainedOldPartial
                    ? "This earlier check gave 4/5 without recording a specific remaining gap. Run Resume Check again for an explanation and a suggested fix."
                    : detail.reason}
                </p>
              </div>
              {detail.reviewerNote && (
                <div className="flex flex-col gap-2 rounded-xl bg-canvas p-3">
                  <h4 className="text-sm font-semibold">AI reviewer</h4>
                  <p className="text-sm leading-relaxed">
                    {detail.reviewerNote}
                  </p>
                </div>
              )}
              <div className="flex flex-wrap gap-2 text-xs text-muted">
                <span className="rounded-md bg-canvas px-2 py-1">
                  {detail.source === "ai"
                    ? "AI writing review"
                    : "Resume check"}
                </span>
                <span className="rounded-md bg-canvas px-2 py-1">
                  {detail.rating === null
                    ? "Excluded from score"
                    : `${detail.rating}/5 · ${ratingAnchors[detail.rating]}`}
                </span>
                {detail.rating !== null && (
                  <span className="rounded-md bg-canvas px-2 py-1">
                    Confidence {formatPercent(detail.confidence)}
                    {detail.source === "ai" ? " · model estimate" : ""}
                  </span>
                )}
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
                        {detail.entryLabel ??
                          `${anchor.section} · ${anchor.field}`}
                        {detail.unitLabel ? ` · ${detail.unitLabel}` : ""}
                        {anchor.page ? ` · page ${anchor.page}` : ""}
                      </p>
                      <blockquote className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
                        {anchor.excerpt || "This field is empty."}
                      </blockquote>
                      {!uploaded && anchor.section !== "export" && (
                        <button
                          type="button"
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
                  {unexplainedOldPartial
                    ? "Run a new check to see what needs improvement. The older report did not explain the missing point."
                    : detail.action}
                </p>
              </div>
              {!uploaded &&
                detail.source === "advisory" &&
                detail.id.startsWith("opening-verb:") && (
                  <OpeningVerbFix
                    key={report.id + detail.id}
                    resumeId={resumeId}
                    runId={report.id}
                    checkId={detail.id}
                    revision={savedRevision}
                    disabled={dirty || locked}
                    beforeRun={beforeRun}
                    onApplied={onApplied}
                  />
                )}
              {!uploaded &&
                detail.source === "ai" &&
                detail.state === "needs-attention" && (
                  <ResumeSuggestion
                    key={`${report.id}:${detail.id}:${savedRevision}`}
                    resumeId={resumeId}
                    reportId={report.id}
                    checkId={detail.id}
                    disabled={dirty}
                    locked={locked}
                    savedRevision={savedRevision}
                    olderReport={savedRevision !== report.draftRevision}
                    beforeRun={beforeRun}
                    onApplied={onApplied}
                  />
                )}
            </article>
          )}
        </div>
      </div>
      <Disclosure title="How this score is calculated" highlight={false}>
        <div className="flex flex-col gap-3 text-sm leading-relaxed text-muted">
          <p>
            Each completed check earns 0 to 5 points. Good means 5/5; 4/5 means
            strong with room to improve. Ogma uses these category weights when
            all checks are available.
          </p>
          <ul className="list-disc ps-5">
            {report.categories.map((category) => (
              <li key={category.id}>
                {category.label} {formatPercent(category.weight)}
              </li>
            ))}
          </ul>
          <p>
            Skipped or uncertain checks are excluded. Your score reflects the
            checks completed.
          </p>
          <p>
            A higher score means your resume passed more of the completed ATS
            checks. It does not guarantee an interview. Compare reports that
            include the same checks; adding AI feedback can change the score.
          </p>
          <p>{report.ai.message}</p>
          <p>
            Included skills:{" "}
            {report.skills.length
              ? report.skills.join(", ")
              : "No skills included."}{" "}
            {uploaded
              ? "These are detected in the uploaded text, not inferred or matched to a job."
              : "These are extracted from the saved CV, not inferred or matched to a job."}
          </p>
        </div>
      </Disclosure>
    </div>
  );
};
