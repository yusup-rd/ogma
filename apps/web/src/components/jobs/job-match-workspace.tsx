"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  jobDetailsSchema,
  type Job,
  type JobDetails,
  type ResumeAttachment,
} from "@ogma/contracts/jobs";
import { ActionButton } from "@/components/ui/action-button";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Skeleton, SkeletonRegion } from "@/components/skeletons/skeleton";
import {
  cacheJob,
  jobListQuery,
  jobToolsQuery,
} from "@/lib/queries/job-queries";
import { queryKeys } from "@/lib/queries/query-keys";
import { conflictingJobFields, mergeJobDraft } from "@/lib/jobs/job-conflicts";
import { JobConflictDialog } from "./job-conflict-dialog";
import { bestMatch } from "@/lib/jobs/fit-guidance";
import { saveJob, jobFailure, JobRequestError } from "@/lib/jobs/job-api";
import { notify } from "@/lib/notifications/notify";
import { ApplicationResumeField } from "./application-resume-field";
import { JobDetailsFields } from "./job-details-fields";
import { JobToolsPanel } from "./job-tools-panel";

interface JobMatchWorkspaceProps {
  initialChoice?: ResumeAttachment;
  jobs: Job[];
  selected: string;
  onSelect: (id: string, choice?: ResumeAttachment, created?: boolean) => void;
  onProtected: (value: boolean) => void;
  loading: boolean;
  failed: boolean;
  retry: () => void;
}
const blank: JobDetails = {
  company: "",
  role: "",
  postingUrl: "",
  description: "",
  status: "saved",
  appliedOn: null,
  interviewRound: 0,
};
export const JobMatchWorkspace = ({
  initialChoice,
  jobs,
  selected,
  onSelect,
  onProtected,
  loading,
  failed,
  retry,
}: JobMatchWorkspaceProps) => {
  const client = useQueryClient();
  const prefix = useId();
  const job = jobs.find((j) => j.id === selected);
  const [editing, setEditing] = useState<{
    base?: Job;
    details: JobDetails;
    id: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [importPending, setImportPending] = useState(false);
  const [importKey, setImportKey] = useState(0);
  const [working, setWorking] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [choice, setChoice] = useState(initialChoice);
  const [automatic, setAutomatic] = useState(false);
  const [review, setReview] = useState<Job>();
  const [recovery, setRecovery] = useState(false);
  const [notice, setNotice] = useState("");
  const recoveryButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [selectionKey, setSelectionKey] = useState(0);
  const [error, setError] = useState("");
  const tools = useQuery(jobToolsQuery(job?.id ?? "", job?.revision ?? 0));
  const report = !editing
    ? tools.data?.history.find((m) => m.kind === "match" && !m.stale)
    : undefined;
  const winner = bestMatch(report?.candidates ?? []);
  const locked = working || dirty || busy || Boolean(review);
  const pending = locked || importPending || Boolean(editing);
  useEffect(() => {
    onProtected(pending);
    if (!pending) return;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [pending, onProtected]);
  const details =
    editing?.details ?? (job ? jobDetailsSchema.parse(job) : blank);
  const attached = job?.submissions[0];
  const attachOnly = Boolean(job && !editing && choice);
  const useAttachment = attached && !automatic;
  const reset = () => {
    setImportKey((key) => key + 1);
    setEditing(undefined);
    setAutomatic(false);
    setRecovery(false);
    setReview(undefined);
    setNotice("");
    setChoice(undefined);
    setError("");
  };
  const applyLatest = (latest: Job, useSaved = false) => {
    if (editing?.base) {
      setEditing({
        ...editing,
        base: latest,
        details: mergeJobDraft(editing.base, editing.details, latest, useSaved),
      });
    }
    setReview(undefined);
    setRecovery(false);
    setError("");
    setNotice(
      "Latest saved changes loaded. Review the application, then save.",
    );
    requestAnimationFrame(() => saveButton.current?.focus());
  };
  const reviewLatest = async () => {
    if (locked || importPending) return;
    setBusy(true);
    try {
      await client.cancelQueries({ queryKey: queryKeys.jobs });
      const rows = await client.fetchQuery({
        ...jobListQuery("all"),
        staleTime: 0,
        retry: false,
      });
      const latest = rows.find((row) => row.id === selected);
      if (!latest || latest.archived) {
        setError(
          latest
            ? "This application was archived. Restore it to continue."
            : "This application was deleted. Copy your edits before cancelling.",
        );
      } else if (
        editing?.base &&
        conflictingJobFields(editing.base, details, latest).length
      ) {
        setReview(latest);
      } else applyLatest(latest);
    } catch (failure) {
      setError(
        failure instanceof JobRequestError && failure.status === 401
          ? await jobFailure(failure, client)
          : "Couldn’t load the latest application. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (
      locked ||
      importPending ||
      recovery ||
      job?.archived ||
      (selected && !job) ||
      (job && !editing && !attachOnly)
    )
      return;
    const parsed = jobDetailsSchema.safeParse(details);
    if (!parsed.success || (!attachOnly && !parsed.data.description)) {
      setError(
        "Enter a company, role and job description. Check the posting link if you added one.",
      );
      return;
    }
    const base = editing?.base ?? job;
    const id = editing?.id ?? base?.id ?? crypto.randomUUID();
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const saved = await saveJob(
        id,
        {
          ...parsed.data,
          id: base ? undefined : id,
          expectedRevision: base?.revision,
          archived: false,
          resume: attachOnly ? choice : undefined,
        },
        Boolean(base),
      );
      await cacheJob(client, saved);
      reset();
      const selectedCV = editing ? choice : undefined;
      setChoice(selectedCV);
      if (editing) setAutomatic(automatic);
      onSelect(saved.id, selectedCV, !base);
      notify.success(base ? "Application updated" : "Job saved");
    } catch (e) {
      setError(await jobFailure(e, client));
      setRecovery(
        Boolean(
          base &&
          e instanceof JobRequestError &&
          e.status === 409 &&
          e.reason !== "resume_revision",
        ),
      );
    } finally {
      setBusy(false);
    }
  };
  if (loading)
    return (
      <SkeletonRegion label="Loading applications">
        <Skeleton className="h-11 w-full" />
      </SkeletonRegion>
    );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {failed && (
        <ActionButton type="button" onClick={retry}>
          Retry loading applications
        </ActionButton>
      )}
      <div className="flex min-w-0 flex-col gap-1.5 lg:w-1/2">
        <span className="text-sm font-medium">Job</span>
        <DropdownSelect
          ariaLabel="Choose a job"
          disabled={pending}
          value={selected}
          triggerClassName="min-h-11"
          options={[
            { value: "", label: "New job" },
            ...jobs.map((j) => ({
              value: j.id,
              label:
                j.role + " · " + j.company + (j.archived ? " (archived)" : ""),
            })),
          ]}
          onValueChange={(id) => {
            reset();
            onSelect(id);
          }}
        />
      </div>
      {selected && !job && !editing ? (
        <InlineAlert>This job is unavailable. Choose another job.</InlineAlert>
      ) : (
        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <form
            className="flex min-w-0 flex-col gap-4 rounded-2xl border border-line bg-paper p-5"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <h2
              id="job-match-details"
              tabIndex={-1}
              className="text-lg font-semibold"
            >
              Job details
            </h2>
            <fieldset
              disabled={locked || job?.archived}
              className="flex min-w-0 flex-col gap-4"
            >
              <JobDetailsFields
                matchOnly
                importKey={importKey}
                details={details}
                errors={{}}
                idPrefix={prefix}
                onBlur={() => {}}
                onImportPendingChange={setImportPending}
                onChange={(next) => {
                  if (!recovery) setError("");
                  setNotice("");
                  setEditing({
                    base: editing?.base ?? job,
                    id: editing?.id ?? job?.id ?? crypto.randomUUID(),
                    details: next,
                  });
                }}
                resumeField={
                  <ApplicationResumeField
                    key={`resume:${selected}`}
                    forTailoring
                    compared={!!report}
                    suggested={winner}
                    disabled={locked || !!job?.archived}
                    value={choice?.id ?? (useAttachment ? "attached" : "")}
                    current={attached}
                    onChange={(value, resume) => {
                      setAutomatic(value === "");
                      setChoice(resume);
                      setSelectionKey((k) => k + 1);
                    }}
                  />
                }
              />
            </fieldset>
            {error && <InlineAlert>{error}</InlineAlert>}
            {notice && <p role="status">{notice}</p>}
            {recovery && (
              <ActionButton
                type="button"
                ref={recoveryButton}
                disabled={locked || importPending}
                onClick={() => void reviewLatest()}
              >
                Review latest application
              </ActionButton>
            )}
            {review && editing?.base && (
              <JobConflictDialog
                baseline={editing.base}
                draft={details}
                latest={review}
                onResolve={(useSaved) => applyLatest(review, useSaved)}
                onCancel={() => {
                  setReview(undefined);
                  requestAnimationFrame(() => recoveryButton.current?.focus());
                }}
              />
            )}
            {job?.archived ? (
              <p>Restore this job in Application Tracker to make changes.</p>
            ) : (
              <>
                {!job && (
                  <p className="text-sm text-muted">
                    Saving a job won’t count as applying. Update its stage in
                    Application Tracker when you apply.
                  </p>
                )}
                {(!job || editing || choice) && (
                  <ActionButton
                    ref={saveButton}
                    type="submit"
                    formNoValidate={attachOnly}
                    variant="primary"
                    disabled={
                      locked ||
                      importPending ||
                      recovery ||
                      Boolean(selected && !job)
                    }
                  >
                    {busy
                      ? "Saving…"
                      : !job || editing
                        ? "Continue"
                        : "Attach selected CV"}
                  </ActionButton>
                )}
              </>
            )}
            {(editing || recovery) && (
              <ActionButton type="button" disabled={locked} onClick={reset}>
                Cancel changes
              </ActionButton>
            )}
          </form>
          <div className="min-w-0 rounded-2xl border border-line bg-paper p-5">
            {job && !editing ? (
              <JobToolsPanel
                key={selectionKey}
                job={job}
                disabled={busy}
                selectedRevision={choice?.expectedRevision}
                onPick={(candidate) =>
                  setChoice({
                    id: candidate.id,
                    expectedRevision: candidate.revision,
                  })
                }
                choice={choice?.id ?? (useAttachment ? attached.id : undefined)}
                onDirty={setDirty}
                onBusy={setWorking}
                onAttached={() => {
                  reset();
                  notify.success("Tailored CV attached");
                }}
              />
            ) : (
              <div className="flex flex-col gap-3">
                <h2 className="text-lg font-semibold">Job Match</h2>
                <p className="text-sm leading-relaxed text-muted">
                  {editing
                    ? "Continue to prepare your resume or cover letter."
                    : "Choose a saved job above or enter a new role and paste its link or description."}
                </p>
                <p className="text-sm leading-relaxed text-muted">
                  Ogma can choose the best saved CV for this job or draft a new
                  resume for your approval.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
