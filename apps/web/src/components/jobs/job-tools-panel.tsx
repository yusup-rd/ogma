"use client";
import { useCallback, useRef, useState } from "react";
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
import { jobToolsQuery } from "@/lib/queries/job-queries";
import { queryKeys } from "@/lib/queries/query-keys";
import { formatNumber } from "@/lib/formatUtil";
import { FitActions } from "./fit-actions";
import { FitResults } from "./fit-results";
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
const letterSchema = z.object({ text: z.string() });
const changesSchema = z.object({
  changes: z.array(jobChangeSchema),
  selected: z.array(z.int().nonnegative()).optional(),
  included: z.array(z.string()).optional(),
});
const identity = z.object({ id: z.uuid() });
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
  const query = useQuery(jobToolsQuery(job.id, job.revision));
  const data = query.data;
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState("");
  const running = useRef(false);
  const [draft, setDraft] = useState("");
  const [consent, setConsent] = useState("");
  const [changes, setChanges] = useState<JobChange[]>([]);
  const [proposal, setProposal] = useState<
    Pick<z.infer<typeof changesSchema>, "included" | "selected">
  >({});
  const [instructions, setInstructions] = useState("");
  const [letter, setLetter] = useState<{
    title: string;
    text: string;
    previous: string;
    saved: boolean;
    id?: string;
    source: string;
  }>();
  const [pinned, setPinned] = useState("");
  const [manual, setManual] = useState(false);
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
    manual || changes.length > 0 || Boolean(letter && !letter.saved);
  const letterDirty = useCallback(
    (value: boolean) => {
      setManual(value);
      onDirty(value || changes.length > 0);
    },
    [onDirty, changes.length],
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
  const active = candidates.filter(
    (c) =>
      !history.some((m) => m.kind === "tailor" && m.id === c.id) &&
      !job.submissions.some((s) => s.id === c.id),
  );
  const reviewed = match?.candidates;
  const recommended = reviewed?.find((c) => c.recommended && c.fit?.suitable);
  const automaticDraft = !choice && !draft ? drafts[0]?.id : undefined;
  const source =
    draft || choice || automaticDraft || recommended?.id || data.profile?.id;
  const current =
    source === "profile"
      ? data.profile
      : candidates.find(
          (c) =>
            c.id === source &&
            (draft ||
              selectedRevision === undefined ||
              selectedRevision === c.revision),
        );
  const result = reviewed?.find(
    (c) => c.id === current?.id && c.revision === current.revision,
  );
  const comparing = !source && !match && active.length > 0;
  const consentSources = comparing ? active : current ? [current] : [];
  const ready = (candidate?: Candidate) =>
    candidate?.fit?.suitable &&
    !candidate.fit.findings.some((f) => f.proof && f.improvement.trim());
  const start = (action: "letter" | "tailor") => {
    setStatus("");
    setLetter(undefined);
    if (!choice && recommended && source === recommended.id)
      onPick(recommended);
    if (
      action === "tailor" &&
      current &&
      (ready(result) || draft || automaticDraft)
    ) {
      setStatus("Your resume is ready. You can use it without changes.");
      void download(current.id);
      return;
    }
    setPinned(data.token);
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
    if (running.current || disabled) return;
    running.current = true;
    onBusy(true);
    setBusy(action);
    setStatus("");
    let stage = action;
    const mutation = {
      method: "POST" as const,
      body: { source: source || undefined, action, token, ...extra },
    };
    let title = documentTitle;
    try {
      if (comparing && (action === "letter" || action === "tailor")) {
        stage = "compare";
        setBusy(stage);
        const saved = await requestJobs(path, materialSchema, {
          method: "POST",
          body: { action: "compare", token },
        });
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
        setPinned(latest.token);
        if (!winner) {
          if (!latest.profile) {
            setPinned("");
            setConsent("");
            setStatus("Add relevant work in Library before continuing.");
          }
          return;
        }
        onPick(winner);
        if (action === "tailor" && ready(winner)) {
          setConsent("");
          setPinned("");
          setStatus("Your recommended CV is ready. No changes were suggested.");
          await download(winner.id, latest.token);
          return;
        }
        mutation.body.source = winner.id;
        mutation.body.token = latest.token;
        title = jobDocumentTitle(winner.title, job.company);
        stage = action;
        setBusy(stage);
      }
      if (action === "letter") {
        const result = await requestJobs(path, letterSchema, mutation);
        setLetter({
          title:
            typeof extra.source === "string" && letter ? letter.title : title,
          text: result.text,
          previous: typeof extra.text === "string" ? extra.text : "",
          saved: false,
          source:
            typeof extra.source === "string"
              ? extra.source
              : (mutation.body.source ?? ""),
        });
        onDirty(true);
      } else if (action === "tailor") {
        const result = await requestJobs(path, changesSchema, mutation);
        if (result.changes.length) {
          setProposal({ selected: result.selected, included: result.included });
          setChanges(result.changes);
          onDirty(true);
        } else {
          if (!changes.length) setPinned("");
          setStatus(
            source === "profile"
              ? "There isn’t enough relevant evidence to draft this resume. Add relevant experience in Library or choose a CV."
              : "No further supported changes found. Review the current CV.",
          );
        }
      } else if (action === "copy" || action === "attach") {
        await requestJobs(path, identity, mutation);
        if (action === "attach") {
          await client.cancelQueries({ queryKey: queryKeys.jobs });
          await client.invalidateQueries({ queryKey: queryKeys.jobs });
          onAttached();
          return;
        }
        await refreshCopies();
        setStatus("Saved in Resumes.");
      } else {
        const saved = await requestJobs(path, materialSchema, mutation);
        if (action === "saveTailor") await refreshCopies();
        else await query.refetch();
        if (action === "saveLetter") {
          setLetter({
            title: saved.title,
            text: saved.text ?? "",
            previous: "",
            saved: true,
            id: saved.id,
            source: saved.source,
          });
          onDirty(false);
        }
        if (action === "saveTailor") {
          setDraft(saved.id);
          setChanges([]);
          setInstructions("");
          setPinned("");
          onDirty(false);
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
      onBusy(false);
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
      {job.archived && reviewed && (
        <FitResults candidates={reviewed} selected={source} />
      )}
      {!job.archived && job.description && (
        <>
          {drafts.length > 0 && (
            <DropdownSelect
              ariaLabel="Document for this job"
              value={draft}
              disabled={dirty || !!busy || !!consent}
              options={[
                { value: "", label: "Use application selection" },
                ...drafts.map((d) => ({
                  value: d.id,
                  label: d.title + " · Version " + formatNumber(d.version),
                })),
              ]}
              onValueChange={(v) => {
                setDraft(v);
                setConsent("");
                setLetter(undefined);
              }}
            />
          )}
          {draft && (
            <div className="flex flex-wrap gap-2">
              <ActionButton
                type="button"
                disabled={dirty || !!busy || !!consent}
                onClick={() => void run("attach")}
              >
                Attach to application
              </ActionButton>
              {!drafts.find((d) => d.id === draft)?.resumeId && (
                <ActionButton
                  type="button"
                  disabled={dirty || !!busy || !!consent}
                  onClick={() => void run("copy")}
                >
                  Save as new CV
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
          {consent && (
            <div
              tabIndex={-1}
              ref={focusConsent}
              className="motion-content flex flex-col gap-2 rounded-xl bg-canvas p-3"
            >
              <p>
                {comparing
                  ? `Check your saved CVs against this job and use the best match to ${consent === "letter" ? "write your cover letter" : "prepare your resume"}? If none qualifies, you can review your saved experience before continuing.`
                  : source === "profile"
                    ? consent === "letter"
                      ? "No saved CV qualifies. Use the CV and Library evidence shown below to write a cover letter without creating a resume?"
                      : "No saved CV qualifies. Ogma will draft a new resume using the CV and Library evidence shown below. You’ll review it before saving."
                    : consent === "letter"
                      ? "Use this CV and the job details to write your cover letter?"
                      : "Check this CV for useful changes and prepare them for review?"}
              </p>
              <ul className="list-inside list-disc wrap-anywhere">
                {consentSources.map((c) => (
                  <li key={c.id}>
                    {c.id === "profile"
                      ? "Saved experience for " + job.role
                      : c.title}
                  </li>
                ))}
              </ul>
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
                  disabled={!!busy || token !== data.token}
                  variant="primary"
                  onClick={() => void run(consent)}
                >
                  Continue
                </ActionButton>
                {token !== data.token && (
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
                  disabled={!!busy || !instructions.trim()}
                  onClick={() => void run("tailor", { changes, instructions })}
                >
                  Adjust with AI
                </ActionButton>
                <ActionButton
                  variant="primary"
                  type="button"
                  disabled={!!busy}
                  onClick={() =>
                    void run("saveTailor", {
                      changes,
                      selected: proposal.selected,
                    })
                  }
                >
                  Approve and save new CV
                </ActionButton>
                <ActionButton
                  type="button"
                  disabled={!!busy}
                  onClick={() => {
                    setChanges([]);
                    setInstructions("");
                    setPinned("");
                    onDirty(false);
                  }}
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
          {past?.candidates && <FitResults candidates={past.candidates} />}
          {past?.kind === "tailor" && (
            <ActionButton type="button" onClick={() => void download(past.id)}>
              Download CV
            </ActionButton>
          )}
          {past?.text && (
            <ActionButton
              type="button"
              onClick={() =>
                setLetter({
                  title: past.title,
                  text: past.text ?? "",
                  previous: "",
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
          previous={letter.previous}
          saved={letter.saved}
          busy={
            !!busy ||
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
              setLetter({ ...letter, text: letter.previous, previous: "" });
              return;
            }
            setLetter(undefined);
            setPinned("");
            setManual(false);
            onDirty(false);
          }}
          onDirtyChange={letterDirty}
        />
      )}
    </fieldset>
  );
};
