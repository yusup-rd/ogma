"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LuCheck, LuLoaderCircle, LuX } from "react-icons/lu";
import { notify } from "@/lib/notifications/notify";
import {
  jobDetailsSchema,
  type Job,
  type JobDetails,
  type ResumeAttachment,
} from "@ogma/contracts/jobs";
import { DialogFrame } from "@/components/ui/dialog-frame";
import { ArchiveActionButton } from "@/components/ui/archive-action-button";
import { ActionButton } from "@/components/ui/action-button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { cacheJob, jobListQuery } from "@/lib/queries/job-queries";
import { queryKeys } from "@/lib/queries/query-keys";
import {
  jobFailure,
  saveJob,
  setJobArchived,
  JobRequestError,
} from "@/lib/jobs/job-api";
import { conflictingJobFields, mergeJobDraft } from "@/lib/jobs/job-conflicts";
import { ResumeRequestError } from "@/lib/resumes/resume-api";
import { dateInputValue } from "@/lib/formatUtil";
import { ApplicationResumeField } from "./application-resume-field";
import { JobDetailsFields } from "./job-details-fields";
import { JobConflictDialog } from "./job-conflict-dialog";

interface JobEditorProps {
  job?: Job;
  canMatch: boolean;
  onClose: (matchId?: string) => void;
}

const fieldMessages: Record<keyof JobDetails, string> = {
  company: "Enter a company name.",
  role: "Enter a role.",
  postingUrl: "Enter a complete http or https link without sign-in details.",
  description: "Keep the description within 50,000 characters.",
  status: "Choose an application stage.",
  appliedOn: "Choose a valid application date.",
  interviewRound: "Enter an interview round from 1 to 20.",
};

export const JobEditor = ({ job, onClose, canMatch }: JobEditorProps) => {
  const [open, setOpen] = useState(true);
  const matchId = useRef<string | undefined>(undefined);
  const close = () => setOpen(false);
  const [base, setBase] = useState(job);
  const [id] = useState(() => job?.id ?? crypto.randomUUID());
  const [initial, setInitial] = useState<JobDetails>(() => ({
    company: job?.company ?? "",
    role: job?.role ?? "",
    description: job?.description ?? "",
    postingUrl: job?.postingUrl ?? "",
    status: job?.status ?? "applied",
    appliedOn: job
      ? job.appliedOn
      : dateInputValue(
          Date.now(),
          Intl.DateTimeFormat().resolvedOptions().timeZone,
        ),
    interviewRound: job?.interviewRound ?? 0,
  }));
  const [details, setDetails] = useState(initial);
  const [initialResumeChoice, setInitialResumeChoice] = useState(
    job?.submissions.length ? "attached" : "",
  );
  const [resumeChoice, setResumeChoice] = useState(initialResumeChoice);
  const [selection, setSelection] = useState<ResumeAttachment | undefined>();
  const [touched, setTouched] = useState<
    Partial<Record<keyof JobDetails, boolean>>
  >({});
  const [discardOpen, setDiscardOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [recoveryNeeded, setRecoveryNeeded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [latestReview, setLatestReview] = useState<Job | null>(null);
  const pending = useRef(false);
  const recoveryPending = useRef(false);
  const recoveryCancelled = useRef(false);
  const active = useRef(true);
  const recoveryButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const discardTrigger = useRef<HTMLElement | null>(null);
  const formId = useId();
  const client = useQueryClient();
  const locked = busy || refreshing || Boolean(base?.archived);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const dirty =
    JSON.stringify(initial) !== JSON.stringify(details) ||
    resumeChoice !== initialResumeChoice;
  const validation = jobDetailsSchema.safeParse(details);
  const invalidFields = new Set(
    validation.success
      ? []
      : validation.error.issues.map((issue) => String(issue.path[0])),
  );
  const fieldError = (key: keyof JobDetails) =>
    touched[key] && invalidFields.has(key) ? fieldMessages[key] : "";
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  const requestClose = (trigger?: HTMLElement) => {
    if (pending.current) return;
    if (recoveryPending.current) {
      recoveryCancelled.current = true;
      void client.cancelQueries({ queryKey: queryKeys.jobList("all") });
    }
    if (!dirty) {
      close();
      return;
    }
    discardTrigger.current =
      trigger ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    setDiscardOpen(true);
  };
  const applyLatest = (latest: Job, useSavedConflicts = false) => {
    const latestDetails = jobDetailsSchema.parse(latest);
    setDetails(
      mergeJobDraft(initial, details, latestDetails, useSavedConflicts),
    );
    setInitial(latestDetails);
    setBase(latest);
    const nextResumeChoice = latest.submissions.length ? "attached" : "";
    if (resumeChoice === initialResumeChoice) {
      setResumeChoice(nextResumeChoice);
      setSelection(undefined);
    }
    setInitialResumeChoice(nextResumeChoice);
    setLatestReview(null);
    setRecoveryNeeded(false);
    setError("");
    setNotice(
      "Latest saved changes loaded. Review the application, then save.",
    );
    requestAnimationFrame(() => saveButton.current?.focus());
  };
  const reviewLatest = async () => {
    if (pending.current || recoveryPending.current) return;
    recoveryPending.current = true;
    recoveryCancelled.current = false;
    setRefreshing(true);
    setNotice("");
    try {
      await client.cancelQueries({ queryKey: queryKeys.jobs });
      if (!active.current || recoveryCancelled.current) return;
      const rows = await client.fetchQuery({
        ...jobListQuery("all"),
        staleTime: 0,
        retry: false,
      });
      if (!active.current || recoveryCancelled.current) return;
      const latest = rows.find((row) => row.id === id);
      if (!latest) {
        setRecoveryNeeded(false);
        setError(
          "This application was deleted elsewhere. Your edits are still here; copy them before closing this form.",
        );
      } else if (latest.archived) {
        setBase(latest);
        setRecoveryNeeded(false);
        setError(
          "This application was archived elsewhere. Restore it to continue. Your edits are still here.",
        );
      } else if (conflictingJobFields(initial, details, latest).length) {
        setLatestReview(latest);
      } else if (latest.revision === base?.revision) {
        setError(
          "Review the selected resume’s latest saved version, then try again. Your edits are still here.",
        );
        setRecoveryNeeded(false);
        requestAnimationFrame(() =>
          form.current
            ?.querySelector<HTMLElement>('[aria-label="Application resume"]')
            ?.focus(),
        );
      } else {
        applyLatest(latest);
      }
    } catch (failure) {
      if (active.current && !recoveryCancelled.current) {
        if (failure instanceof ResumeRequestError && failure.status === 401)
          setError(await jobFailure(failure, client));
        else
          setError(
            "Couldn’t load the latest application. Your edits are still here. Try again.",
          );
      }
    } finally {
      recoveryPending.current = false;
      if (active.current) setRefreshing(false);
    }
  };
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogFrame
        size="lg"
        contentProps={{
          onCloseAutoFocus: (event) => {
            event.preventDefault();
            onClose(matchId.current);
          },
        }}
        responsivePadding={false}
        contentClassName="gap-0 overflow-hidden p-0"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
          <div className="flex flex-col gap-1.5">
            <Dialog.Title className="text-xl font-semibold tracking-tight">
              {base ? "Edit application" : "Add application"}
            </Dialog.Title>
            <Dialog.Description className="text-sm leading-relaxed text-muted">
              Company and role are required. Attach the resume you used and
              track the application from here.
            </Dialog.Description>
          </div>
          <ActionButton
            type="button"
            aria-label="Close application form"
            disabled={busy}
            className="size-11 shrink-0 border-0 bg-transparent px-0"
            onClick={(event) => requestClose(event.currentTarget)}
          >
            <LuX aria-hidden="true" className="size-5" />
          </ActionButton>
        </header>
        <form
          ref={form}
          noValidate
          className="flex min-h-0 flex-col"
          aria-busy={busy}
          onSubmit={async (event) => {
            event.preventDefault();
            if (
              pending.current ||
              recoveryPending.current ||
              base?.archived ||
              recoveryNeeded
            )
              return;
            const match = Boolean(matchId.current);
            matchId.current = undefined;
            if (match && base && !dirty) {
              matchId.current = base.id;
              close();
              return;
            }
            const parsed = jobDetailsSchema.safeParse(details);
            if (!parsed.success || invalidFields.size) {
              setTouched({
                company: true,
                role: true,
                postingUrl: true,
                description: true,
                status: true,
                appliedOn: true,
                interviewRound: true,
              });
              requestAnimationFrame(() =>
                form.current
                  ?.querySelector<HTMLElement>('[aria-invalid="true"]')
                  ?.focus(),
              );
              return;
            }
            pending.current = true;
            setBusy(true);
            setError("");
            setNotice("");
            setRecoveryNeeded(false);
            try {
              const saved = await saveJob(
                id,
                base
                  ? {
                      ...parsed.data,
                      resume: selection,
                      archived: base.archived,
                      expectedRevision: base.revision,
                    }
                  : { id, ...parsed.data, resume: selection },
                Boolean(base),
              );
              await cacheJob(client, saved);
              if (match) matchId.current = saved.id;
              notify.success(
                base ? "Application updated" : "Application added",
              );
              close();
            } catch (failure) {
              setError(await jobFailure(failure, client));
              setRecoveryNeeded(
                failure instanceof ResumeRequestError &&
                  failure.status === 409 &&
                  !(
                    failure instanceof JobRequestError &&
                    failure.reason === "resume_revision"
                  ),
              );
              if (
                failure instanceof JobRequestError &&
                failure.reason === "resume_revision"
              )
                requestAnimationFrame(() =>
                  form.current
                    ?.querySelector<HTMLElement>(
                      '[aria-label="Application resume"]',
                    )
                    ?.focus(),
                );
            } finally {
              pending.current = false;
              setBusy(false);
            }
          }}
        >
          <div className="min-h-0 overflow-y-auto px-5 pb-5 sm:px-6 sm:pb-6">
            <fieldset
              disabled={locked}
              className="flex min-w-0 flex-col gap-4 disabled:opacity-60"
            >
              <JobDetailsFields
                details={details}
                errors={{
                  company: fieldError("company"),
                  role: fieldError("role"),
                  postingUrl: fieldError("postingUrl"),
                  appliedOn: fieldError("appliedOn"),
                  interviewRound: fieldError("interviewRound"),
                }}
                resumeField={
                  <ApplicationResumeField
                    current={base?.submissions[0]}
                    value={resumeChoice}
                    disabled={locked}
                    onChange={(value, selected) => {
                      setResumeChoice(value);
                      setSelection(selected);
                    }}
                  />
                }
                idPrefix={formId}
                onChange={setDetails}
                onBlur={(key) =>
                  setTouched((previous) => ({ ...previous, [key]: true }))
                }
              />
            </fieldset>
            {canMatch && !base?.archived && (
              <ActionButton
                type="button"
                onClick={() => {
                  matchId.current = id;
                  form.current?.requestSubmit(saveButton.current ?? undefined);
                }}
                disabled={locked || recoveryNeeded}
                className="mt-4 w-full"
              >
                {base && !dirty
                  ? "Tailor CV & Cover Letter"
                  : "Save and tailor documents"}
              </ActionButton>
            )}
          </div>
          <footer className="flex shrink-0 flex-col gap-3 border-t border-line px-5 py-4 sm:px-6">
            {error && <InlineAlert>{error}</InlineAlert>}
            {notice && (
              <p role="status" className="text-sm leading-relaxed text-muted">
                {notice}
              </p>
            )}
            {base?.archived && (
              <ArchiveActionButton
                archived
                noun="Application"
                subject={`${base.role} at ${base.company}`}
                onChange={async () => {
                  const saved = await setJobArchived(base, false);
                  await cacheJob(client, saved);
                  setBase(saved);
                  setError("");
                  if (conflictingJobFields(initial, details, saved).length) {
                    setRecoveryNeeded(true);
                    setNotice(
                      "Application restored. Review saved changes before saving your edits.",
                    );
                    setLatestReview(saved);
                  } else applyLatest(saved);
                  return async () => {
                    const restored = await setJobArchived(saved, true);
                    await cacheJob(client, restored);
                    if (active.current) {
                      setBase(restored);
                      setRecoveryNeeded(false);
                    }
                  };
                }}
              />
            )}
            {recoveryNeeded && (
              <ActionButton
                ref={recoveryButton}
                type="button"
                disabled={locked}
                className="self-start"
                onClick={() => void reviewLatest()}
              >
                {refreshing ? "Loading latest…" : "Review latest application"}
              </ActionButton>
            )}
            <div className="flex justify-end gap-2">
              <ActionButton
                type="button"
                disabled={busy}
                onClick={(event) => requestClose(event.currentTarget)}
              >
                Cancel
              </ActionButton>
              <ActionButton
                ref={saveButton}
                type="submit"
                disabled={locked || recoveryNeeded}
                variant="primary"
              >
                {busy ? (
                  <LuLoaderCircle
                    aria-hidden="true"
                    className="size-4 animate-spin motion-reduce:animate-none"
                  />
                ) : (
                  <LuCheck aria-hidden="true" className="size-4" />
                )}
                Save application
              </ActionButton>
            </div>
            {busy && (
              <p role="status" className="sr-only">
                Saving application…
              </p>
            )}
          </footer>
        </form>
      </DialogFrame>
      {latestReview && (
        <JobConflictDialog
          baseline={initial}
          draft={details}
          latest={latestReview}
          onResolve={(useSaved) => applyLatest(latestReview, useSaved)}
          onCancel={() => {
            setLatestReview(null);
            requestAnimationFrame(() => recoveryButton.current?.focus());
          }}
        />
      )}
      <Dialog.Root open={discardOpen} onOpenChange={setDiscardOpen}>
        <DialogFrame
          size="sm"
          layer="top"
          contentProps={{
            onCloseAutoFocus: (event) => {
              event.preventDefault();
              if (open && discardTrigger.current?.isConnected)
                discardTrigger.current.focus();
            },
          }}
        >
          <Dialog.Title className="text-lg font-semibold tracking-tight">
            Discard application edits?
          </Dialog.Title>
          <Dialog.Description className="text-sm leading-relaxed text-muted">
            Your changes haven’t been saved. Keep editing or discard them.
          </Dialog.Description>
          <div className="flex flex-wrap justify-end gap-2">
            <ActionButton type="button" onClick={() => setDiscardOpen(false)}>
              Keep editing
            </ActionButton>
            <ActionButton
              type="button"
              className="border-transparent bg-danger text-white hover:bg-danger-hover active:bg-danger-hover"
              onClick={() => {
                setDiscardOpen(false);
                close();
              }}
            >
              Discard edits
            </ActionButton>
          </div>
        </DialogFrame>
      </Dialog.Root>
    </Dialog.Root>
  );
};
