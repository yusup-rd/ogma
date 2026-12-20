"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  jobBrief,
  jobDraftBrief,
  jobDocumentTitle,
  jobPdfName,
  jobChangeSchema,
  materialSchema,
  type Candidate,
  type Job,
  type JobChange,
} from "@ogma/contracts/jobs";
import { z } from "zod";
import { aiIssueMessage } from "@ogma/contracts/resume-report";
import { ActionButton } from "@/components/ui/action-button";
import { ResizableTextarea } from "@/components/ui/form-fields";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { Disclosure } from "@/components/ui/disclosure";
import { SkeletonRegion, Skeleton } from "@/components/skeletons/skeleton";
import { requestJobs, JobRequestError, jobFailure } from "@/lib/jobs/job-api";
import {
  attachmentAttemptsSnapshot,
  saveAttachmentAttempt,
  subscribeToAttachmentAttempts,
} from "@/lib/jobs/attachment-attempts";
import { jobListQuery, jobToolsQuery } from "@/lib/queries/job-queries";
import { queryKeys } from "@/lib/queries/query-keys";
import { formatNumber } from "@/lib/formatUtil";
import { FitActions } from "./fit-actions";
import { FitResults } from "./fit-results";
import { useLetterPdfQueue } from "./letter-pdf";
import { LetterReview } from "./letter-review";

interface JobToolsPanelProps {
  onPick: (candidate: Candidate) => void;
  selectedRevision?: number;
  disabled: boolean;
  job: Job;
  choice?: string;
  onDirty: (value: boolean) => void;
  onBusy: (value: boolean) => void;
  onAttached: () => void;
}
interface LetterState {
  title: string;
  text: string;
  saved: boolean;
  id?: string;
  source: string;
  previous?: Omit<LetterState, "previous">;
}
const letterSchema = z.object({ text: z.string() });
const changesSchema = z.object({
  changes: z.array(jobChangeSchema),
  selected: z.array(z.int().nonnegative()).optional(),
  included: z.array(z.string()).optional(),
});
const identity = z.object({ id: z.uuid() });
const attemptsSchema = z.record(z.uuid(), z.uuid());
function toolFailure(error: unknown, action: string) {
  if (error instanceof Error && error.name === "TimeoutError")
    return "This request took too long. Refresh the job to check for a saved result before trying again.";
  if (error instanceof JobRequestError) {
    if (error.issue?.code === "rate-limit") {
      const { status, retryAfterSeconds } = error.issue;
      const message =
        status === 429
          ? "The AI service reached its rate limit."
          : "Ogma paused before sending the next request to stay within the token limit.";
      return (
        message +
        (retryAfterSeconds
          ? ` Try again in ${formatNumber(retryAfterSeconds)} ${retryAfterSeconds === 1 ? "second" : "seconds"}.`
          : " Try again shortly.")
      );
    }
    if (error.issue?.code === "input-limit" && action === "compare")
      return "This comparison is too large. Select fewer CVs or shorten the job description and try again.";
    if (error.issue?.code === "input-limit")
      return "This request is too large. Shorten the job description to the key requirements or trim the CV text and try again.";
    if (error.status === 409)
      return "The application or CV changed. Reopen this application before trying again.";
    if (error.status === 400)
      return "Check the job requirements and selected CV, then try again.";
    if (error.issue?.code === "invalid-response" && action === "compare")
      return "Ogma couldn’t verify the comparison. No scores were saved. Try again.";
    if (error.issue && error.issue.code !== "internal-error")
      return aiIssueMessage(error.issue);
  }
  return "Could not finish. Your saved documents are safe. Try again.";
}

export const JobToolsPanel = ({
  onPick,
  selectedRevision,
  disabled,
  job,
  choice,
  onDirty,
  onBusy,
  onAttached,
}: JobToolsPanelProps) => {
  const client = useQueryClient();
  const toolsQuery = jobToolsQuery(job.id, job.revision);
  const query = useQuery(toolsQuery);
  const data = query.data;
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState("");
  const running = useRef(false);
  const pendingAttachments = attemptsSchema.parse(
    JSON.parse(
      useSyncExternalStore(
        subscribeToAttachmentAttempts,
        () => attachmentAttemptsSnapshot(job.id),
        () => "{}",
      ),
    ),
  );
  const [reattachDraft, setReattachDraft] = useState<string>();
  const liveChoice = useRef(choice);
  useLayoutEffect(() => {
    liveChoice.current = choice;
  }, [choice]);
  const [draftSelection, setDraftSelection] = useState<{
    id: string;
    automatic: boolean;
    pending?: { revision: number; count: number; updatedAt: number };
  }>();
  const [consent, setConsent] = useState("");
  const [consentSource, setConsentSource] = useState<string>();
  const [excluded, setExcluded] = useState<string[]>([]);
  const [changes, setChanges] = useState<JobChange[]>([]);
  const [proposal, setProposal] = useState<
    Pick<z.infer<typeof changesSchema>, "included" | "selected"> & {
      source?: string;
    }
  >({});
  const [instructions, setInstructions] = useState("");
  const [letter, setLetter] = useState<LetterState>();
  const [pinned, setPinned] = useState("");
  const [manual, setManual] = useState<string>();
  const queue = useLetterPdfQueue();
  const [historyId, setHistoryId] = useState("");
  const path = "/" + job.id + "/tools";

  const focusConsent = useCallback((panel: HTMLDivElement | null) => {
    if (!panel) return;
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
  }, []);
  const token = pinned || data?.token;
  const file = useCallback(
    async (
      action: string,
      sourceId?: string,
      text?: string,
      revision = token,
    ) => {
      const response = await fetch("/api/jobs" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          source: sourceId,
          text,
          token: revision,
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.startsWith("application/pdf")
      )
        throw new Error();
      return response.blob();
    },
    [path, token],
  );
  const pdf = useCallback(
    (text: string) => file("pdf", letter?.id ?? letter?.source, text),
    [letter?.id, letter?.source, file],
  );
  const dirty =
    manual !== undefined ||
    changes.length > 0 ||
    Boolean(letter && !letter.saved);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => {
    onBusy(!!busy);
  }, [busy, onBusy]);
  useEffect(
    () => () => {
      onDirty(false);
      onBusy(false);
    },
    [onDirty, onBusy],
  );
  if (!data)
    return (
      <>
        {query.isError ? (
          <ActionButton type="button" onClick={() => void query.refetch()}>
            Retry job tools
          </ActionButton>
        ) : (
          <SkeletonRegion label="Loading job tools">
            <Skeleton className="h-11" />
          </SkeletonRegion>
        )}
      </>
    );
  const { history, candidates } = data;
  const match = history.find((m) => m.kind === "match" && !m.stale);
  const drafts = history.filter((m) => m.kind === "tailor" && !m.stale);
  const cachedTools = () => client.getQueryState(toolsQuery.queryKey);
  const pending = draftSelection?.pending;
  const draftPending =
    pending &&
    (query.isFetching ||
      (pending.revision === job.revision
        ? (cachedTools()?.dataUpdateCount ?? 0) <= pending.count
        : query.dataUpdatedAt <= pending.updatedAt));
  const selectedDraft = draftPending
    ? undefined
    : drafts.find((m) => m.id === draftSelection?.id);
  if (draftSelection?.id && !draftPending) {
    if (!selectedDraft) setDraftSelection({ id: "", automatic: false });
    else if (pending)
      setDraftSelection({ id: draftSelection.id, automatic: false });
  } else if (!draftSelection && !choice) {
    const next = drafts[0];
    if (next) setDraftSelection({ id: next.id, automatic: true });
  }
  const draft =
    draftSelection?.automatic && choice ? undefined : selectedDraft?.id;
  const liveDocuments = candidates.filter(
    (c) =>
      c.sourceKind === "live" ||
      (c.sourceKind === undefined &&
        !history.some((m) => m.kind === "tailor" && m.id === c.id) &&
        !job.submissions.some((s) => s.id === c.id)),
  );
  const active = data.comparisonCandidates ?? liveDocuments;
  const reviewed = match?.candidates;
  const recommended = reviewed?.find((c) => c.recommended && c.fit?.suitable);
  const source = draft || choice || recommended?.id || data.profile?.id;
  const current =
    source === "profile"
      ? data.profile
      : candidates.find(
          (c) =>
            c.id === source &&
            (draft ||
              selectedRevision === undefined ||
              (selectedRevision === c.revision && liveDocuments.includes(c))),
        );
  const result = reviewed?.find(
    (c) =>
      c.id === current?.id &&
      c.revision === current.revision &&
      liveDocuments.some((document) => document.id === c.id),
  );
  const comparing =
    consent === "compare" || (!source && !match && active.length > 0);
  const consentSources = comparing
    ? active.filter((c) => !excluded.includes(c.id))
    : current
      ? [current]
      : [];
  const reviewedSource = current && `${current.id}:${current.revision}`;
  const approvalChanged =
    changes.length > 0 &&
    (proposal.source !== reviewedSource ||
      (source === "profile"
        ? token !== data.token
        : token?.split(".")[0] !== data.token.split(".")[0]));
  const proposalChanged =
    changes.length > 0 &&
    (proposal.source !== reviewedSource || token !== data.token);
  const consentChanged =
    token !== data.token ||
    (consent !== "compare" && consentSource !== reviewedSource);
  const discardChanges = () => {
    setChanges([]);
    setProposal({});
    setInstructions("");
    setPinned("");
  };
  const ready = (candidate?: Candidate) =>
    candidate?.fit?.suitable &&
    !candidate.fit.findings.some((f) => f.proof && f.improvement.trim());
  const start = (action: "letter" | "tailor") => {
    setStatus("");
    setLetter(undefined);
    if (!choice && recommended && source === recommended.id)
      onPick(recommended);
    if (action === "tailor" && current && (ready(result) || draft)) {
      setStatus("Your resume is ready. You can use it without changes.");
      void download(current.id);
      return;
    }
    setPinned(data.token);
    setConsentSource(reviewedSource);
    setConsent(action);
  };
  const past = history.find((m) => m.id === historyId);
  const documentTitle = jobDocumentTitle(
    job.submissions.find((s) => s.id === source)?.resumeTitle ??
      current?.title ??
      "CV",
    job.company,
  );
  const refreshCopies = async () => {
    await Promise.all(
      [queryKeys.resumeLists, queryKeys.jobTools].map(async (queryKey) => {
        await client.cancelQueries({ queryKey });
        await client.invalidateQueries({ queryKey });
      }),
    );
  };
  const run = async (action: string, extra: Record<string, unknown> = {}) => {
    const attachSource =
      typeof extra.source === "string" ? extra.source : draft;
    const recoveryId =
      action === "attach" && typeof extra.attemptId === "string"
        ? extra.attemptId
        : undefined;
    if (running.current || disabled || (job.archived && !recoveryId)) return;
    if (action === consent && consentChanged) return;
    if (
      (action === "tailor" && proposalChanged) ||
      (action === "saveTailor" && approvalChanged) ||
      (action === "attach" &&
        (!attachSource ||
          (!recoveryId && !drafts.some((m) => m.id === attachSource))))
    )
      return;
    running.current = true;
    setBusy(action);
    setStatus("");
    setReattachDraft(undefined);
    let stage = action;
    const mutation = {
      method: "POST" as const,
      body: { source: source || undefined, action, token, ...extra },
    };
    const authorized = async (body: Record<string, unknown>) => {
      const { approval } = await requestJobs(
        path + "/consent",
        z.object({ approval: z.string() }),
        { method: "POST", body },
      );
      return { method: "POST" as const, body: { ...body, approval } };
    };
    try {
      if (
        comparing &&
        (action === "letter" || action === "tailor" || action === "compare")
      ) {
        stage = "compare";
        setBusy(stage);
        const saved = await requestJobs(
          path,
          materialSchema,
          await authorized({
            action: "compare",
            token,
            comparisonIds: consentSources.map((c) => c.id),
          }),
        );
        const refreshed = await query.refetch({ throwOnError: true });
        const latest = refreshed.data;
        if (!latest?.history.some((m) => m.id === saved.id && !m.stale)) {
          setConsent("");
          setPinned("");
          setStatus(
            "Your CVs or job details changed. Start again with the latest version.",
          );
          return;
        }
        const winner = saved.candidates?.find(
          (c) => c.recommended && c.fit?.suitable,
        );
        if (action === "compare") {
          setPinned("");
          setConsent("");
          return;
        }
        if (liveChoice.current !== choice) {
          setConsent("");
          setPinned("");
          setStatus("The selected CV changed. Review it before continuing.");
          return;
        }
        setPinned(latest.token);
        if (!winner) {
          if (!latest.profile) {
            setPinned("");
            setConsent("");
            setStatus("Add relevant work in Library before continuing.");
          } else
            setConsentSource(`${latest.profile.id}:${latest.profile.revision}`);
          return;
        }
        setConsentSource(`${winner.id}:${winner.revision}`);
        onPick(winner);
        if (action === "tailor" && ready(winner)) {
          setConsent("");
          setPinned("");
          setStatus("Your recommended CV is ready. No changes were suggested.");
          await download(winner.id, latest.token);
          return;
        }
        return;
      }
      if (action === "letter") {
        const result = await requestJobs(
          path,
          letterSchema,
          await authorized(mutation.body),
        );
        setManual(undefined);
        setLetter({
          title:
            typeof extra.source === "string" && letter
              ? letter.title
              : documentTitle,
          text: result.text,
          previous:
            typeof extra.text === "string" && letter
              ? {
                  title: letter.title,
                  id: letter.id,
                  source: letter.source,
                  text: extra.text,
                  saved: letter.saved && extra.text === letter.text,
                }
              : undefined,
          saved: false,
          source:
            typeof extra.source === "string"
              ? extra.source
              : (mutation.body.source ?? ""),
        });
      } else if (action === "tailor") {
        const result = await requestJobs(
          path,
          changesSchema,
          await authorized(mutation.body),
        );
        if (result.changes.length) {
          setProposal({
            selected: result.selected,
            included: result.included,
            source: reviewedSource,
          });
          setChanges(result.changes);
        } else {
          if (!changes.length) setPinned("");
          setStatus(
            source === "profile"
              ? "There isn’t enough relevant evidence to draft this resume. Add relevant experience in Library or choose a CV."
              : "No further supported changes found. Review the current CV.",
          );
        }
      } else if (action === "attach" && attachSource) {
        const stored = attemptsSchema.parse(
          JSON.parse(attachmentAttemptsSnapshot(job.id)),
        )[attachSource];
        if (stored !== recoveryId) return;
        const attemptId = recoveryId ?? crypto.randomUUID();
        saveAttachmentAttempt(job.id, attachSource, attemptId);
        const { id } = await requestJobs(path, identity, {
          ...mutation,
          body: {
            ...mutation.body,
            source: attachSource,
            token: data.token,
            attemptId,
          },
        });
        await client.cancelQueries({ queryKey: queryKeys.jobs });
        await client.invalidateQueries({
          queryKey: queryKeys.jobs,
          refetchType: "none",
        });
        const latest = (await client.fetchQuery(jobListQuery("all"))).find(
          (entry) => entry.id === job.id,
        );
        saveAttachmentAttempt(job.id, attachSource);
        if (latest?.submissions[0]?.id === id) onAttached();
        else {
          setStatus(
            latest?.submissions.length
              ? "The earlier draft was saved. A newer CV is currently attached."
              : "The earlier draft was saved.",
          );
          if (latest && !latest.archived) setReattachDraft(attachSource);
        }
        return;
      } else if (action === "copy" || action === "recoverCopy") {
        await requestJobs(path, identity, mutation);
        await refreshCopies();
        setStatus("Saved in Resumes.");
      } else {
        const saved = await requestJobs(path, materialSchema, mutation);
        if (action === "saveTailor") {
          const cached = cachedTools();
          setDraftSelection({
            id: saved.id,
            automatic: false,
            pending: {
              revision: job.revision,
              count: cached?.dataUpdateCount ?? 0,
              updatedAt: cached?.dataUpdatedAt ?? 0,
            },
          });
          setChanges([]);
          setInstructions("");
          setPinned("");
          await refreshCopies();
        } else await query.refetch();
        if (action === "saveLetter") {
          setLetter({
            title: saved.title,
            text: saved.text ?? "",
            saved: true,
            id: saved.id,
            source: saved.source,
          });
          setManual(undefined);
        }
        setStatus(
          action === "saveTailor"
            ? `Saved “${saved.title}” in Resumes. Your original CV is unchanged.`
            : `Saved cover letter “${saved.title}” with this application.`,
        );
      }
      if (action !== "letter" && action !== "tailor") setPinned("");
      setConsent("");
    } catch (error) {
      setStatus(
        error instanceof JobRequestError && error.status === 401
          ? await jobFailure(error, client)
          : toolFailure(error, stage),
      );
    } finally {
      running.current = false;
      setBusy("");
    }
  };
  const download = async (id: string, revision = token) => {
    try {
      const url = URL.createObjectURL(
        await file("resume", id, undefined, revision),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = jobPdfName(
        history.find((m) => m.id === id)?.title ??
          candidates.find((c) => c.id === id)?.title ??
          documentTitle,
        false,
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      setStatus("Could not download. Try again.");
    }
  };
  return (
    <fieldset
      disabled={disabled}
      tabIndex={-1}
      aria-label="Job Match"
      className="flex min-w-0 flex-col gap-3 text-sm leading-relaxed"
    >
      <h2 className="text-lg font-semibold">Job Match</h2>
      {query.isError && (
        <ActionButton type="button" onClick={() => void query.refetch()}>
          Refresh failed. Retry
        </ActionButton>
      )}
      {!job.description && (
        <p>Add a job description to compare CVs or generate a letter.</p>
      )}
      {match?.totalCandidates && reviewed && (
        <p role="status">
          Comparison covers only {formatNumber(reviewed.length)} of{" "}
          {formatNumber(match.totalCandidates)} active CVs. Recommendations
          apply only to those selected.
        </p>
      )}
      {!!reviewed?.[0]?.fit?.unassessed?.length && (
        <p>
          Some mandatory requirements weren’t assessed. No CV is recommended.
        </p>
      )}
      {consent && !comparing && reviewed && source === "profile" && (
        <FitResults candidates={reviewed} />
      )}
      {(job.archived || !job.description) && changes.length > 0 && (
        <ActionButton type="button" disabled={!!busy} onClick={discardChanges}>
          Discard
        </ActionButton>
      )}
      {job.archived && reviewed && (
        <FitResults candidates={reviewed} selected={source} />
      )}
      {!job.archived && job.description && (
        <>
          {drafts.length > 0 && (
            <DropdownSelect
              ariaLabel="Document for this job"
              value={draft ?? ""}
              disabled={dirty || !!busy || !!consent || draftPending}
              options={[
                { value: "", label: "Use application selection" },
                ...drafts.map((d) => ({
                  value: d.id,
                  label: d.title + " · Version " + formatNumber(d.version),
                })),
              ]}
              onValueChange={(v) => {
                setDraftSelection({ id: v, automatic: false });
                setConsent("");
                setLetter(undefined);
              }}
            />
          )}
          {draft && (
            <div className="flex flex-wrap gap-2">
              {!pendingAttachments[draft] && draft !== reattachDraft && (
                <ActionButton
                  type="button"
                  disabled={dirty || !!busy || !!consent}
                  onClick={() => void run("attach")}
                >
                  Attach to application
                </ActionButton>
              )}
              {(selectedDraft?.copyRecovery || !selectedDraft?.resumeId) && (
                <ActionButton
                  type="button"
                  disabled={dirty || !!busy || !!consent}
                  onClick={() =>
                    void run(
                      selectedDraft?.copyRecovery ? "recoverCopy" : "copy",
                    )
                  }
                >
                  {selectedDraft?.copyRecovery
                    ? "Create a fresh CV copy"
                    : "Save as new CV"}
                </ActionButton>
              )}
              <ActionButton type="button" onClick={() => void download(draft)}>
                Download CV
              </ActionButton>
            </div>
          )}
          {!dirty && !consent && (
            <FitActions
              selected={current}
              result={result}
              profile={source === "profile"}
              empty={!source && !comparing}
              unavailable={!!source && !current}
              busy={disabled || !!busy}
              onStart={start}
              onDownload={draft ? undefined : (id) => void download(id)}
            />
          )}
          {!dirty && !consent && reviewed && !draft && (
            <FitResults candidates={reviewed} selected={source} />
          )}
          {!dirty &&
            !consent &&
            (match?.totalCandidates ||
              (!match && source === "profile" && active.length > 0)) && (
              <ActionButton
                type="button"
                disabled={!!busy}
                onClick={() => {
                  setExcluded([]);
                  setStatus("");
                  setPinned(data.token);
                  setConsent("compare");
                }}
              >
                {match ? "Change CVs to compare" : "Compare CVs"}
              </ActionButton>
            )}
          {consent && (
            <div
              tabIndex={-1}
              ref={focusConsent}
              className="motion-content flex flex-col gap-2 rounded-xl bg-canvas p-3"
            >
              <p>
                {consent === "compare"
                  ? "Compare the selected CVs with this job?"
                  : comparing
                    ? "Compare the selected CVs first. You can review the suggested evidence before drafting."
                    : source === "profile"
                      ? consent === "letter"
                        ? "No CV was recommended. Use the CV and Library evidence shown below to write a cover letter without creating a resume?"
                        : "No CV was recommended. Ogma will draft a new resume using the CV and Library evidence shown below. You’ll review it before saving."
                      : consent === "letter"
                        ? "Use this CV and the job details to write your cover letter?"
                        : "Check this CV for useful changes and prepare them for review?"}
              </p>
              {comparing &&
              (active.length > 1 ||
                (active.length === 1 && consentSources.length === 0)) ? (
                <fieldset disabled={!!busy} className="min-w-0">
                  <legend className="font-medium">
                    CVs to compare · {formatNumber(consentSources.length)} of{" "}
                    {formatNumber(active.length)}
                  </legend>
                  <div className="max-h-60 overflow-y-auto">
                    {active.map((c) => (
                      <label
                        key={c.id}
                        className="flex min-h-11 items-center gap-2 wrap-anywhere"
                      >
                        <input
                          type="checkbox"
                          className="size-4 shrink-0"
                          checked={!excluded.includes(c.id)}
                          onChange={() => {
                            setStatus("");
                            if (!consentSources.length) setPinned(data.token);
                            setExcluded((ids) =>
                              ids.includes(c.id)
                                ? ids.filter((id) => id !== c.id)
                                : [...ids, c.id],
                            );
                          }}
                        />
                        {c.title}
                      </label>
                    ))}
                  </div>
                  {!consentSources.length && <p>Choose at least one CV.</p>}
                </fieldset>
              ) : (
                <ul className="list-inside list-disc wrap-anywhere">
                  {consentSources.map((c) => (
                    <li key={c.id}>
                      {c.id === "profile"
                        ? "Saved experience for " + job.role
                        : c.title}
                    </li>
                  ))}
                </ul>
              )}
              <Disclosure title="View text being sent">
                <div className="max-h-60 overflow-auto wrap-anywhere whitespace-pre-wrap">
                  {[
                    job.company,
                    job.role,
                    comparing
                      ? jobBrief(job.description)
                      : jobDraftBrief(job.description, history),
                    ...consentSources.flatMap((c) => ["", c.title, ...c.lines]),
                  ].join("\n")}
                </div>
              </Disclosure>
              <div className="flex gap-2">
                <ActionButton
                  type="button"
                  disabled={!!busy || consentChanged || !consentSources.length}
                  variant="primary"
                  onClick={() => void run(consent)}
                >
                  Continue
                </ActionButton>
                {consentChanged && (
                  <span>
                    Source changed. Cancel and review the updated details.
                  </span>
                )}
                <ActionButton
                  type="button"
                  disabled={!!busy}
                  onClick={() => {
                    setStatus("");
                    setConsent("");
                    setPinned("");
                  }}
                >
                  Cancel
                </ActionButton>
              </div>
            </div>
          )}
          {changes.length > 0 && (
            <div className="motion-content flex flex-col gap-3">
              <p className="wrap-anywhere">
                Review each change. Approval saves “{documentTitle}” in Resumes
                and keeps your original CV unchanged.
              </p>
              {source === "profile" && (
                <Disclosure title="Experience included in the new resume">
                  <p className="whitespace-pre-wrap">
                    {proposal.included?.join("\n")}
                  </p>
                </Disclosure>
              )}
              {changes.map((c) => (
                <div
                  key={c.index}
                  className="rounded-xl border border-line p-3 wrap-anywhere"
                >
                  {c.before && (
                    <>
                      <strong>Before</strong>
                      <p>{c.before}</p>
                    </>
                  )}
                  <strong className="text-accent">
                    {source === "profile" ? "New summary" : "After"}
                  </strong>
                  <p>{c.after}</p>
                </div>
              ))}
              <label>
                Adjust instructions
                <ResizableTextarea
                  className="block text-base md:text-sm"
                  value={instructions}
                  maxLength={1200}
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <ActionButton
                  type="button"
                  disabled={!!busy || proposalChanged || !instructions.trim()}
                  onClick={() => void run("tailor", { changes, instructions })}
                >
                  Adjust with AI
                </ActionButton>
                <ActionButton
                  variant="primary"
                  type="button"
                  disabled={!!busy || approvalChanged}
                  onClick={() =>
                    void run("saveTailor", {
                      changes,
                      selected: proposal.selected,
                    })
                  }
                >
                  Approve and save new CV
                </ActionButton>
                {approvalChanged && (
                  <p role="status">
                    Source changed. Discard these changes and review the current
                    CV.
                  </p>
                )}
                {proposalChanged && !approvalChanged && (
                  <p role="status">
                    Evidence changed. You can save these edits or discard them
                    and review the latest evidence before adjusting with AI.
                  </p>
                )}
                <ActionButton
                  type="button"
                  disabled={!!busy}
                  onClick={discardChanges}
                >
                  Discard
                </ActionButton>
              </div>
            </div>
          )}
        </>
      )}
      {busy && (
        <p role="status">
          {busy === "compare"
            ? "Comparing CVs…"
            : busy === "letter"
              ? "Writing cover letter…"
              : busy === "tailor"
                ? "Reviewing your CV…"
                : "Saving…"}
        </p>
      )}
      {status && <p role="status">{status}</p>}
      {!dirty &&
        history
          .filter((m) => m.kind === "tailor" && pendingAttachments[m.id])
          .map((m) => (
            <ActionButton
              key={m.id}
              type="button"
              disabled={!!busy || !!consent}
              onClick={() =>
                void run("attach", {
                  source: m.id,
                  attemptId: pendingAttachments[m.id],
                })
              }
            >
              Recover attachment for {m.title}
            </ActionButton>
          ))}
      {reattachDraft &&
        !job.archived &&
        !dirty &&
        drafts.some((m) => m.id === reattachDraft) && (
          <ActionButton
            type="button"
            disabled={!!busy || !!consent}
            onClick={() => void run("attach", { source: reattachDraft })}
          >
            Attach this draft again
          </ActionButton>
        )}
      {history.length > 0 && !dirty && (
        <Disclosure title="Saved reports and documents">
          <DropdownSelect
            ariaLabel="Saved version"
            value={historyId}
            disabled={!!busy}
            options={[
              { value: "", label: "Choose a version" },
              ...history.map((m) => ({
                value: m.id,
                label:
                  formatNumber(m.version) +
                  " · " +
                  (m.kind === "letter" ? "Letter · " : "") +
                  m.title +
                  (m.stale ? " · Earlier source" : ""),
              })),
            ]}
            onValueChange={(v) => {
              setHistoryId(v);
              setLetter(undefined);
            }}
          />
          {past?.candidates && (
            <>
              {past.totalCandidates && (
                <p>
                  Only {formatNumber(past.candidates.length)} of{" "}
                  {formatNumber(past.totalCandidates)} CVs were compared.
                </p>
              )}
              <FitResults candidates={past.candidates} />
            </>
          )}
          {past?.kind === "tailor" && (
            <>
              <ActionButton
                type="button"
                onClick={() => void download(past.id)}
              >
                Download CV
              </ActionButton>
              {past.copyRecovery && past.id !== draft && !job.archived && (
                <ActionButton
                  type="button"
                  disabled={!!busy || !!consent}
                  onClick={() => void run("recoverCopy", { source: past.id })}
                >
                  Create a fresh CV copy
                </ActionButton>
              )}
            </>
          )}
          {past?.text && (
            <ActionButton
              type="button"
              onClick={() =>
                setLetter({
                  title: past.title,
                  text: past.text ?? "",
                  saved: true,
                  id: past.id,
                  source: past.source,
                })
              }
            >
              Open letter
            </ActionButton>
          )}
        </Disclosure>
      )}
      {letter && (
        <LetterReview
          key={letter.source}
          title={letter.title}
          text={letter.text}
          previous={letter.previous?.text ?? ""}
          saved={letter.saved}
          busy={!!busy}
          readOnly={
            job.archived ||
            Boolean(letter.id && history.find((m) => m.id === letter.id)?.stale)
          }
          pdf={pdf}
          onSave={(text) =>
            void run("saveLetter", { text, source: letter.id ?? letter.source })
          }
          onAdjust={(text, instructions, passage) =>
            void run("letter", {
              text,
              instructions,
              passage,
              source: letter.id ?? letter.source,
            })
          }
          onDiscard={() => {
            if (letter.previous) {
              setLetter(letter.previous);
              setManual(undefined);
              if (letter.previous.saved) setPinned("");
              return;
            }
            setLetter(undefined);
            setPinned("");
            setManual(undefined);
          }}
          queue={queue}
          manual={manual}
          onManualChange={setManual}
        />
      )}
    </fieldset>
  );
};
