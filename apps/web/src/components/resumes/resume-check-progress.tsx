"use client";

import { useId } from "react";
import { LuCheck, LuCircleAlert, LuLoaderCircle } from "react-icons/lu";
import {
  stages,
  stageLabels,
  type ResumeReport,
} from "@ogma/contracts/resume-report";
import { formatPercent } from "@/lib/formatUtil";

interface ResumeCheckProgressProps {
  report: ResumeReport;
  hasPreviousReport?: boolean;
}

export const ResumeCheckProgress = ({
  report,
  hasPreviousReport = false,
}: ResumeCheckProgressProps) => {
  const labelId = useId();
  const running = report.status === "running";
  const aiIncomplete =
    !running &&
    report.ai.requested &&
    ["partial", "unavailable"].includes(report.ai.status);
  const progress = report.ai.progress;
  const completed = Math.min(
    progress?.completedParts ?? 0,
    progress?.totalParts ?? 0,
  );
  const total = progress?.totalParts ?? 0;
  // Milestones describe completed work, not elapsed time. AI review receives
  // most of the range; the last points are reserved for preparing the report.
  const percent = !running
    ? 100
    : {
        preparing: 0,
        parsing: 15,
        content: 20 + Math.floor(70 * (total ? completed / total : 0)),
        skills: 94,
        recommendations: 98,
      }[report.stage];
  const currentRange =
    progress?.firstPart && progress.lastPart
      ? `${progress.firstPart}–${progress.lastPart} of ${total}`
      : null;
  const detail = aiIncomplete
    ? "Review finished. Some writing checks could not be completed."
    : total && (!running || report.stage === "content")
      ? running && progress?.phase === "reviewing" && currentRange
        ? `Reviewing ${currentRange} text sections`
        : running && progress?.phase === "recovering"
          ? "Checking writing feedback"
          : `Reviewed ${completed} of ${total} text sections`
      : !running
        ? "Your results are ready."
        : stageLabels[report.stage];
  return (
    <div
      data-resume-check-progress
      tabIndex={-1}
      className="flex flex-col gap-3 rounded-xl border border-accent/25 bg-accent-soft p-4"
    >
      <div className="flex items-center justify-between gap-4 text-sm font-semibold">
        <p id={labelId}>
          {running
            ? "Checking your resume"
            : aiIncomplete
              ? "Resume Check finished"
              : "Resume Check complete"}
        </p>
        <span className="text-accent tabular-nums">
          {formatPercent(percent / 100)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${formatPercent(percent / 100)} · ${detail}`}
        className="h-2 overflow-hidden rounded-full bg-line"
      >
        <div
          className="h-full rounded-full bg-accent transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `translateX(${percent - 100}%)` }}
        />
      </div>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="flex items-start gap-2 text-sm"
      >
        {running ? (
          <LuLoaderCircle
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 animate-spin text-accent motion-reduce:animate-none"
          />
        ) : aiIncomplete ? (
          <LuCircleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-danger"
          />
        ) : (
          <LuCheck
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-success"
          />
        )}
        <div className="flex flex-col gap-1">
          <p className="font-medium">{detail}</p>
          {running && report.stage === "content" && total > 0 && (
            <p className="text-xs text-muted">
              {progress?.phase === "waiting"
                ? "Waiting for the AI service."
                : `Reviewed ${completed} of ${total} text sections`}
            </p>
          )}
        </div>
      </div>
      {running && (
        <>
          <ol
            className="flex flex-wrap gap-2 text-xs text-muted"
            aria-label="Resume Check steps"
          >
            {stages.map((stage, index) => (
              <li
                key={stage}
                aria-current={report.stage === stage ? "step" : undefined}
                className="inline-flex items-center gap-1.5 rounded-md bg-paper px-2 py-1 aria-[current=step]:font-semibold aria-[current=step]:text-accent"
              >
                {index < stages.indexOf(report.stage) && (
                  <LuCheck aria-hidden="true" className="size-3.5" />
                )}
                {stageLabels[stage]}
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted">
            You can leave and return to check progress.
            {hasPreviousReport && " Your previous report stays below."}
          </p>
        </>
      )}
    </div>
  );
};
