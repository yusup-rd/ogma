"use client";

import { Collapsible } from "@/components/ui/collapsible";

import { useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  LuArrowUpRight,
  LuChevronDown,
  LuLoaderCircle,
  LuPencil,
  LuPlus,
  LuTrash2,
} from "react-icons/lu";
import {
  jobStatusSchema,
  type Job,
  type JobStatus,
} from "@ogma/contracts/jobs";
import { ArchiveActionButton } from "@/components/ui/archive-action-button";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { InlineAlert } from "@/components/ui/inline-alert";
import { notify } from "@/lib/notifications/notify";
import { formatDateOnly } from "@/lib/formatUtil";
import { cacheJob, removeCachedJob } from "@/lib/queries/job-queries";
import {
  deleteJob,
  jobFailure,
  setJobArchived,
  updateJobStage,
} from "@/lib/jobs/job-api";
import { jobStatuses } from "@/lib/jobs/job-status";
import { ApplicationDocuments } from "./application-documents";

interface JobCardProps {
  job: Job;
  onEdit: (trigger: HTMLButtonElement) => void;
  onArchived: () => void;
}

export const JobCard = ({ job, onEdit, onArchived }: JobCardProps) => {
  const client = useQueryClient();
  const detailsId = useId();
  const [expanded, setExpanded] = useState(false);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const stageOptions = jobStatuses.map((option) =>
    option.value === "interviewing" && job.status === "interviewing"
      ? {
          ...option,
          label: job.interviewRound
            ? `Interview · Round ${job.interviewRound}`
            : "Interview",
        }
      : option,
  );
  const changeStage = async (status: JobStatus, round = job.interviewRound) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await cacheJob(client, await updateJobStage(job, status, round));
      notify.success("Application stage updated");
    } catch (failure) {
      setError(await jobFailure(failure, client, "action"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <li className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
        <div className="flex w-full min-w-0 flex-col gap-0.5 sm:w-auto sm:flex-1">
          <h3 title={job.role} className="truncate text-sm font-semibold">
            {job.role}
          </h3>
          <p title={job.company} className="truncate text-xs text-muted">
            {job.company}
            <span aria-hidden="true"> &middot; </span>
            {job.status === "saved"
              ? "Saved opportunity"
              : job.appliedOn
                ? formatDateOnly(job.appliedOn)
                : "Date not set"}
          </p>
        </div>
        <div className="flex w-full shrink-0 items-center gap-1 sm:w-auto">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:w-44 sm:flex-none">
            {job.archived ? (
              <span className="px-3 text-sm text-muted">
                {
                  stageOptions.find((option) => option.value === job.status)
                    ?.label
                }
              </span>
            ) : (
              <DropdownSelect
                ariaLabel={`Stage for ${job.role}`}
                disabled={busy || job.archived}
                value={job.status}
                options={stageOptions}
                triggerClassName="min-h-11 text-base sm:text-sm"
                onValueChange={(value) => {
                  const status = jobStatusSchema.parse(value);
                  if (status !== job.status) void changeStage(status);
                }}
              />
            )}
            {busy && (
              <LuLoaderCircle
                aria-label="Saving stage"
                className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
              />
            )}
          </div>
          {!job.archived && (
            <button
              type="button"
              disabled={busy}
              aria-label={`Edit ${job.role}`}
              title="Edit application"
              onClick={(event) => onEdit(event.currentTarget)}
              className="pressable-action grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas"
            >
              <LuPencil aria-hidden="true" className="size-4" />
            </button>
          )}
          <button
            type="button"
            aria-label={`Details for ${job.role}`}
            aria-expanded={expanded}
            aria-controls={detailsId}
            title={expanded ? "Hide details" : "Show details"}
            onClick={() => setExpanded((value) => !value)}
            className="pressable-action grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas aria-expanded:bg-accent-soft aria-expanded:text-accent"
          >
            <LuChevronDown
              aria-hidden="true"
              className={
                expanded
                  ? "motion-chevron size-4 rotate-180"
                  : "motion-chevron size-4"
              }
            />
          </button>
        </div>
      </div>
      <Collapsible
        id={detailsId}
        open={expanded}
        className="border-t border-line bg-canvas/40 px-4 py-3"
      >
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-sm font-medium wrap-anywhere">
            {job.role} at {job.company}
          </p>
          {job.description && (
            <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-muted">
              {job.description}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1">
            {job.postingUrl && (
              <a
                href={job.postingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="pressable-action inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-accent hover:bg-accent-soft"
              >
                Job posting
                <LuArrowUpRight aria-hidden="true" className="size-4" />
              </a>
            )}
            <ApplicationDocuments job={job} />
            {job.status === "interviewing" &&
              job.interviewRound > 0 &&
              !job.archived && (
                <button
                  type="button"
                  disabled={busy || job.interviewRound >= 20}
                  onClick={() =>
                    void changeStage(
                      "interviewing",
                      Math.max(1, job.interviewRound) + 1,
                    )
                  }
                  className="pressable-action inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-accent hover:bg-accent-soft disabled:opacity-50"
                >
                  <LuPlus aria-hidden="true" className="size-4" />
                  Next round
                </button>
              )}
            <ArchiveActionButton
              archived={job.archived}
              noun="Application"
              subject={`${job.role} at ${job.company}`}
              disabled={busy}
              className="border-transparent bg-transparent px-2 font-medium text-muted"
              onRemoved={onArchived}
              onChange={async () => {
                const saved = await setJobArchived(job, !job.archived);
                await cacheJob(client, saved);
                return async () => {
                  await cacheJob(
                    client,
                    await setJobArchived(saved, job.archived),
                  );
                };
              }}
            />
            {job.archived && (
              <ConfirmationDialog
                title="Delete application?"
                description={`Permanently delete ${job.role} at ${job.company}, its saved resume copies and its chart history. Your original resumes will remain in Resumes.`}
                confirmLabel="Delete application"
                destructive
                trigger={
                  <button
                    type="button"
                    className="pressable-action inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-danger hover:bg-danger/10"
                  >
                    <LuTrash2 aria-hidden="true" className="size-4" />
                    Delete
                  </button>
                }
                action={async () => {
                  try {
                    await deleteJob(job);
                    await removeCachedJob(client, job.id);
                    notify.success("Application deleted");
                    onArchived();
                  } catch (failure) {
                    throw new Error(
                      await jobFailure(failure, client, "action"),
                    );
                  }
                }}
              />
            )}
          </div>
        </div>
      </Collapsible>
      {error && (
        <div className="px-4 pb-3">
          <InlineAlert>{error}</InlineAlert>
        </div>
      )}
    </li>
  );
};
