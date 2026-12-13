"use client";

import { Skeleton, SkeletonRegion } from "@/components/skeletons/skeleton";
import { useState } from "react";
import type { ResumeSummary } from "@ogma/contracts/resume-workspace";
import { useQuery } from "@tanstack/react-query";
import type { JobSubmission, ResumeAttachment } from "@ogma/contracts/jobs";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { resumeListQuery } from "@/lib/queries/resume-queries";

interface ApplicationResumeFieldProps {
  current?: JobSubmission;
  value: string;
  disabled: boolean;
  onChange: (value: string, selection?: ResumeAttachment) => void;
}

export const ApplicationResumeField = ({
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
      <span className="text-sm font-medium">Resume (optional)</span>
      {resumes.isPending ? (
        <SkeletonRegion label="Loading resumes…">
          <Skeleton className="h-11 w-full rounded-lg" />
        </SkeletonRegion>
      ) : (
        <DropdownSelect
          ariaLabel="Application resume"
          value={value}
          triggerClassName="min-h-11 text-base md:text-sm"
          disabled={disabled || resumes.isPending}
          options={[
            ...(current
              ? [{ value: "attached", label: `Keep ${current.resumeTitle}` }]
              : [{ value: "", label: "Choose later" }]),
            ...choices.map((resume) => ({
              value: resume.id,
              label: resume.title,
            })),
          ]}
          onValueChange={(next) => {
            const selected = resumes.data?.find((resume) => resume.id === next);
            setPinned(selected ?? null);
            onChange(
              next,
              selected
                ? { id: selected.id, expectedRevision: selected.draftRevision }
                : undefined,
            );
          }}
        />
      )}
      <p className="text-xs leading-relaxed text-muted">
        A saved copy stays with this application as you edit your resume later.
      </p>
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
