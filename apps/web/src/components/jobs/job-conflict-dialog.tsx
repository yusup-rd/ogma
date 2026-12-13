"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useRef, useState } from "react";
import type { JobDetails } from "@ogma/contracts/jobs";
import { ActionButton } from "@/components/ui/action-button";
import { DialogFrame } from "@/components/ui/dialog-frame";
import { formatDateOnly, formatNumber } from "@/lib/formatUtil";
import {
  conflictingJobFields,
  jobDetailLabels,
} from "@/lib/jobs/job-conflicts";
import { jobStatuses } from "@/lib/jobs/job-status";

interface JobConflictDialogProps {
  baseline: JobDetails;
  draft: JobDetails;
  latest: JobDetails;
  onResolve: (useSaved: boolean) => void;
  onCancel: () => void;
}

const fieldValue = (details: JobDetails, field: keyof JobDetails) => {
  if (field === "status")
    return jobStatuses.find(({ value }) => value === details.status)?.label;
  if (field === "appliedOn")
    return details.appliedOn ? formatDateOnly(details.appliedOn) : "Not set";
  if (field === "interviewRound")
    return details.interviewRound
      ? formatNumber(details.interviewRound)
      : "Unknown";
  return details[field] || "Not set";
};

export const JobConflictDialog = ({
  baseline,
  draft,
  latest,
  onResolve,
  onCancel,
}: JobConflictDialogProps) => {
  const [open, setOpen] = useState(true);
  const choice = useRef<boolean | undefined>(undefined);
  const close = (useSaved?: boolean) => {
    choice.current = useSaved;
    setOpen(false);
  };
  const conflicts = conflictingJobFields(baseline, draft, latest);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogFrame
        size="xl"
        layer="top"
        contentProps={{
          onCloseAutoFocus: (event) => {
            event.preventDefault();
            if (choice.current === undefined) onCancel();
            else onResolve(choice.current);
          },
        }}
      >
        <Dialog.Title className="text-lg font-semibold tracking-tight">
          Review application changes
        </Dialog.Title>
        <Dialog.Description className="text-sm leading-relaxed text-muted">
          These fields changed in both versions. Choose which values to keep.
          Your other edits stay, and saved changes to untouched fields are
          included.
        </Dialog.Description>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
          {conflicts.map((field) => (
            <section
              key={field}
              className="flex flex-col gap-2 border-t border-line pt-3"
            >
              <h3 className="text-sm font-semibold">
                {jobDetailLabels[field]}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { label: "Saved value", details: latest },
                  { label: "Your edit", details: draft },
                ].map(({ label, details }) => (
                  <div key={label} className="flex min-w-0 flex-col gap-1">
                    <p className="text-xs font-medium text-muted">{label}</p>
                    <p
                      tabIndex={0}
                      role="region"
                      aria-label={`${jobDetailLabels[field]}: ${label}`}
                      className="max-h-48 overflow-auto rounded-lg bg-canvas px-3 py-2 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap"
                    >
                      {fieldValue(details, field)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <ActionButton onClick={() => close()}>Cancel</ActionButton>
          <ActionButton onClick={() => close(true)}>
            Use saved values
          </ActionButton>
          <ActionButton variant="primary" onClick={() => close(false)}>
            Keep my edits
          </ActionButton>
        </div>
      </DialogFrame>
    </Dialog.Root>
  );
};
