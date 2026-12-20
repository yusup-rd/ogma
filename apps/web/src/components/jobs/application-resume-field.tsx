"use client";

import { Skeleton, SkeletonRegion } from "@/components/skeletons/skeleton";
import { useState } from "react";
import type { ResumeSummary } from "@ogma/contracts/resume-workspace";
import { useQuery } from "@tanstack/react-query";
import type {
  Candidate,
  JobSubmission,
  ResumeAttachment,
} from "@ogma/contracts/jobs";

import { DropdownSelect } from "@/components/ui/dropdown-select";
import { resumeListQuery } from "@/lib/queries/resume-queries";

interface ApplicationResumeFieldProps {
  forTailoring?: boolean;
  suggested?: Candidate;
  compared?: boolean;
  current?: JobSubmission;
  value: string;
  disabled: boolean;
  onChange: (value: string, selection?: ResumeAttachment) => void;
}

export const ApplicationResumeField = ({
  suggested,
  compared,
  forTailoring = false,
  current,
  value,
  disabled,
  onChange,
}: ApplicationResumeFieldProps) => {
  const resumes = useQuery(resumeListQuery(false));
  const [pinned, setPinned] = useState<Pick<
    ResumeSummary,
    "id" | "title" | "draftRevision"
  > | null>(null);
  const available = resumes.data ?? [];
  const winner = available.find(
    (r) => r.id === suggested?.id && r.draftRevision === suggested.revision,
  );
  const badge = suggested?.recommended ? "Recommended" : "Best available";
  const select = (next: string) => {
    const selected = available.find((r) => r.id === next);
    setPinned(selected ?? null);
    onChange(
      next,
      selected
        ? { id: selected.id, expectedRevision: selected.draftRevision }
        : undefined,
    );
  };
  const choices: Pick<ResumeSummary, "id" | "title" | "draftRevision">[] =
    available.map((resume) => (pinned?.id === resume.id ? pinned : resume));
  if (pinned && !choices.some((resume) => resume.id === pinned.id))
    choices.push(pinned);
  const newer =
    pinned &&
    available.find(
      (resume) =>
        resume.id === pinned.id &&
        resume.draftRevision !== pinned.draftRevision,
    );
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="text-sm font-medium">CV to use (optional)</span>
      </div>
      {resumes.isPending ? (
        <SkeletonRegion label="Loading resumes…">
          <Skeleton className="h-11 w-full rounded-lg" />
        </SkeletonRegion>
      ) : (
        <DropdownSelect
          ariaLabel="CV to use (optional)"
          value={value}
          triggerClassName="min-h-11 text-base md:text-sm"
          disabled={disabled || resumes.isPending}
          options={[
            ...(forTailoring || !current
              ? [
                  {
                    value: "",
                    label: forTailoring
                      ? "Choose automatically"
                      : "Choose later",
                  },
                ]
              : []),
            ...(current
              ? [{ value: "attached", label: `Keep ${current.resumeTitle}` }]
              : []),
            ...choices.map((resume) => ({
              value: resume.id,
              label: resume.title,
              suffix:
                winner?.id === resume.id &&
                winner.draftRevision === resume.draftRevision ? (
                  <span className="text-xs font-semibold text-accent">
                    {badge}
                  </span>
                ) : undefined,
            })),
          ]}
          onValueChange={select}
        />
      )}
      {compared && (
        <p
          role="status"
          className="text-sm font-medium wrap-anywhere text-accent"
        >
          {winner
            ? (suggested?.recommended ? "Best fit" : "Best available match") +
              " · " +
              winner.title
            : suggested
              ? "Refresh your CVs to review the match."
              : "No recommendation from this comparison."}
        </p>
      )}
      {!compared && (
        <p className="text-xs leading-relaxed text-muted">
          {forTailoring && !value
            ? "Ogma will choose a CV when you request a document."
            : "A saved copy stays with this application as you edit your resume later."}
        </p>
      )}
      {resumes.isError && (
        <button
          type="button"
          onClick={() => void resumes.refetch()}
          className="min-h-11 self-start rounded-lg text-sm font-medium text-accent underline"
        >
          Retry resumes
        </button>
      )}
      {newer && (
        <button
          type="button"
          disabled={disabled}
          className="min-h-11 self-start rounded-lg text-sm font-medium text-accent underline"
          onClick={() => {
            setPinned(newer);
            onChange(newer.id, {
              id: newer.id,
              expectedRevision: newer.draftRevision,
            });
          }}
        >
          Use latest saved version
        </button>
      )}
    </div>
  );
};
