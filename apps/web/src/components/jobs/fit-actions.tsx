"use client";
import type { Candidate } from "@ogma/contracts/jobs";
import { ActionButton, ActionLink } from "@/components/ui/action-button";
import { FitSummary } from "./fit-results";

interface FitActionsProps {
  selected?: Candidate;
  result?: Candidate;
  profile: boolean;
  unavailable: boolean;
  empty: boolean;
  busy: boolean;
  onStart: (action: "letter" | "tailor") => void;
  onDownload?: (id: string) => void;
}

export const FitActions = ({
  selected,
  result,
  profile,
  unavailable,
  empty,
  busy,
  onStart,
  onDownload,
}: FitActionsProps) => {
  if (unavailable)
    return (
      <p role="status">
        This CV has changed. Choose its latest version in Job details.
      </p>
    );
  if (empty)
    return (
      <>
        <p>Add your experience before preparing a resume or cover letter.</p>
        <ActionLink className="self-start" href="/library?from=new-resume">
          Add experience in Library
        </ActionLink>
      </>
    );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted">
        {profile
          ? "No saved CV qualifies for this job. Ogma can draft a new resume from your saved experience. You’ll review it before saving."
          : selected
            ? `Using ${selected.title} for this job.`
            : "Ogma will check your saved CVs and choose the best fit for this job."}
      </p>
      <div className="flex flex-wrap gap-2">
        <ActionButton
          type="button"
          variant="primary"
          disabled={busy}
          onClick={() => onStart("tailor")}
        >
          Get resume
        </ActionButton>
        <ActionButton
          type="button"
          disabled={busy}
          onClick={() => onStart("letter")}
        >
          Get cover letter
        </ActionButton>
      </div>
      {result?.fit && (
        <FitSummary candidate={result} selected={!result.recommended} />
      )}
      {selected && !profile && onDownload && (
        <ActionButton
          type="button"
          className="self-start"
          disabled={busy}
          onClick={() => onDownload(selected.id)}
        >
          Download current CV
        </ActionButton>
      )}
    </div>
  );
};
