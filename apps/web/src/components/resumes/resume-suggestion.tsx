import { useId, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { LuLoaderCircle } from "react-icons/lu";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  savedResumeSchema,
  type SavedResume,
} from "@ogma/contracts/resume-workspace";
import {
  rewriteSuggestionSchema,
  type RewritePreview,
  type RewriteSuggestion,
} from "@ogma/contracts/resume-suggestions";
import { requestResume, ResumeRequestError } from "@/lib/resumes/resume-api";
import { cacheResumeSummary } from "@/lib/queries/resume-queries";
import { queryKeys } from "@/lib/queries/query-keys";
import { ActionButton } from "@/components/ui/action-button";
import { DialogFrame } from "@/components/ui/dialog-frame";
import { Disclosure } from "@/components/ui/disclosure";
import { InlineAlert } from "@/components/ui/inline-alert";

import { suggestionSourceQuery } from "@/lib/queries/resume-report-queries";

interface ResumeSuggestionProps {
  savedRevision: number;
  olderReport: boolean;
  locked: boolean;
  resumeId: string;
  reportId: string;
  checkId: string;
  disabled: boolean;
  beforeRun: () => Promise<number | null>;
  onApplied: (saved: SavedResume) => void;
}
export const ResumeSuggestion = ({
  resumeId,
  reportId,
  checkId,
  disabled,
  savedRevision,
  olderReport,
  locked,
  beforeRun,
  onApplied,
}: ResumeSuggestionProps) => {
  const client = useQueryClient();
  const detailHelpId = useId();
  const primaryAction = useRef<HTMLButtonElement>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const detailInput = useRef<HTMLTextAreaElement>(null);
  const suggestionContainer = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<RewritePreview | null>(null);
  const [suggestion, setSuggestion] = useState<RewriteSuggestion | null>(null);
  const [mode, setMode] = useState<"draft" | "review" | "refine" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [updateNotice, setUpdateNotice] = useState("");
  const [detail, setDetail] = useState("");
  const base = `/${resumeId}/analysis-runs/${reportId}`;
  const options = suggestionSourceQuery(
    resumeId,
    reportId,
    checkId,
    savedRevision,
  );
  const source = useQuery({
    ...options,
    enabled: olderReport && !disabled && !locked,
  });
  const updated = source.data && "status" in source.data ? source.data : null;
  const handleError = (cause: unknown) => {
    if (
      cause instanceof ResumeRequestError &&
      [409, 410].includes(cause.status)
    ) {
      setSuggestion(null);
      setPreview(null);
      setMode(null);
      setError(
        cause.status === 410
          ? "This draft expired. Generate a new suggestion."
          : "The passage or settings changed. Reopen the suggestion to review the latest text.",
      );
    } else setError("Could not prepare or apply this suggestion. Try again.");
  };
  const prepare = async () => {
    setBusy(true);
    setError("");
    try {
      if ((await beforeRun()) !== savedRevision) {
        setError("Wait for your edits to finish saving, then try again.");
        return;
      }
      const next = await client.fetchQuery({ ...options, staleTime: 0 });
      if ("status" in next) return;
      setPreview(next);
      setMode("draft");
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(false);
    }
  };
  const generate = async () => {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      if ((await beforeRun()) !== preview.expectedRevision) {
        setError(
          "Your resume changed. Reopen the suggestion to review the latest text.",
        );
        return;
      }
      const next = await requestResume(
        `${base}/suggestions`,
        rewriteSuggestionSchema,
        {
          method: "POST",
          body: {
            checkId,
            fingerprint: preview.fingerprint,
            detail,
            ...(mode === "refine" &&
              suggestion?.id && { previousDraftId: suggestion.id }),
          },
        },
      );
      const refining = mode === "refine";
      const comparable = (text: string) => text.trim().replace(/\s+/gu, " ");
      const unchanged =
        refining &&
        suggestion?.replacement &&
        (!next.replacement ||
          comparable(next.replacement) === comparable(suggestion.replacement));
      setUpdateNotice(
        refining
          ? unchanged
            ? "The wording is unchanged. You can adjust your instructions or keep the current draft."
            : "Draft updated."
          : "",
      );
      if (refining && suggestion?.replacement && !next.replacement) {
        setSuggestion({
          ...suggestion,
          question: next.question,
          example: next.example,
        });
      } else {
        setSuggestion(next);
        setMode(unchanged ? "refine" : next.replacement ? "review" : "draft");
      }
      requestAnimationFrame(() =>
        (next.replacement && !unchanged
          ? reviewTitle.current
          : detailInput.current
        )?.focus(),
      );
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!suggestion?.id) return;
    setBusy(true);
    setError("");
    try {
      if ((await beforeRun()) !== suggestion.expectedRevision) {
        setError("Your resume changed. Generate a new suggestion.");
        return;
      }
      const saved = await requestResume(
        `/${resumeId}/suggestions/${suggestion.id}/apply`,
        savedResumeSchema,
        {
          method: "POST",
          body: { expectedRevision: suggestion.expectedRevision },
        },
      );
      try {
        await client.cancelQueries({
          predicate: (query) =>
            query.queryKey[0] === "resumes" && query.queryKey[2] === resumeId,
        });
        await cacheResumeSummary(client, saved);
        await client.invalidateQueries({
          queryKey: queryKeys.checkpoints(resumeId),
          refetchType: "none",
        });
        await client.invalidateQueries({
          queryKey: queryKeys.resumeReport(resumeId, "pdf"),
          refetchType: "none",
        });
      } catch {
        // The write is committed. A cache refresh failure must not hide its result.
      }
      client.setQueryData(
        queryKeys.suggestionSource(
          resumeId,
          reportId,
          checkId,
          saved.draftRevision,
        ),
        { status: "changed", currentText: suggestion.replacement },
      );
      setMode(null);
      onApplied(saved);
    } catch (cause) {
      handleError(cause);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      ref={suggestionContainer}
      tabIndex={-1}
      aria-label="AI suggestion"
      className="flex flex-col gap-3"
    >
      {updated ? (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-xl bg-success-soft p-3 text-sm"
        >
          <strong>
            {updated.currentText
              ? "Passage updated"
              : "This passage has changed"}
          </strong>
          <p>
            {updated.currentText ??
              "The original passage can no longer be matched to this finding."}
          </p>
        </div>
      ) : (
        <ActionButton
          variant="primary"
          ref={primaryAction}
          type="button"
          disabled={
            locked || disabled || busy || (olderReport && source.isLoading)
          }
          onClick={() => {
            if (suggestion?.replacement) setMode("review");
            else void prepare();
          }}
          className="self-start"
        >
          {busy && (
            <LuLoaderCircle
              aria-hidden="true"
              className="size-4 animate-spin motion-reduce:animate-none"
            />
          )}
          {olderReport && source.isLoading
            ? "Checking passage…"
            : suggestion?.replacement
              ? "Review draft"
              : "Suggest a fix"}
        </ActionButton>
      )}
      {(locked || disabled) && (
        <p className="text-sm text-muted">
          {locked
            ? "Unlock your resume to apply suggestions."
            : "Save your edits to use suggestions."}
        </p>
      )}
      {error && !mode && <InlineAlert>{error}</InlineAlert>}
      <Dialog.Root
        open={mode !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setMode(null);
        }}
      >
        <DialogFrame
          size="xl"
          contentProps={{
            onCloseAutoFocus: (event) => {
              const target =
                primaryAction.current ?? suggestionContainer.current;
              if (target?.isConnected) {
                event.preventDefault();
                target.focus();
              }
            },
          }}
        >
          <Dialog.Title
            ref={reviewTitle}
            tabIndex={-1}
            className="text-xl font-semibold"
          >
            {mode !== "draft" ? "Review suggested edit" : "Suggest a fix?"}
          </Dialog.Title>
          <Dialog.Description className="text-sm text-muted">
            {mode !== "draft"
              ? "Applying saves this passage and creates a checkpoint."
              : "AI will use this passage and its context to draft an edit."}
          </Dialog.Description>
          <h4 className="text-sm font-semibold">Before</h4>
          <p className="rounded-xl border border-line bg-canvas p-3 text-sm">
            {preview?.before}
          </p>
          {mode !== "draft" && suggestion?.replacement && (
            <>
              <h4 className="text-sm font-semibold">After</h4>
              <p className="rounded-xl bg-success-soft p-3 text-sm">
                {suggestion.replacement}
              </p>
              {updateNotice && (
                <p role="status" className="text-sm font-medium">
                  {updateNotice}
                </p>
              )}
              {suggestion.reviewNote && (
                <p
                  role="status"
                  className="rounded-xl bg-warning-soft p-3 text-sm text-warning"
                >
                  {suggestion.reviewNote}
                </p>
              )}
              {mode === "review" && (
                <button
                  type="button"
                  disabled={busy}
                  className="min-h-10 self-start rounded-lg px-2 text-sm font-semibold text-accent enabled:active:bg-accent-soft"
                  onClick={() => {
                    setError("");
                    setUpdateNotice("");
                    setMode("refine");
                    requestAnimationFrame(() => detailInput.current?.focus());
                  }}
                >
                  Adjust instructions
                </button>
              )}
            </>
          )}
          {mode !== "review" && (
            <>
              {mode === "draft" && (
                <Disclosure title="Context sent to AI">
                  <p className="text-sm whitespace-pre-wrap">
                    {preview?.context}
                  </p>
                </Disclosure>
              )}
              {suggestion?.question &&
                !suggestion.replacement &&
                suggestion.explanation && (
                  <p role="status" className="text-sm text-muted">
                    {suggestion.explanation}
                  </p>
                )}
              {suggestion?.question && suggestion.example && (
                <div className="rounded-xl bg-canvas p-3 text-sm">
                  <p className="font-semibold">Example you can adapt</p>
                  <p>{suggestion.example}</p>
                  <button
                    type="button"
                    disabled={busy}
                    className="min-h-10 text-sm font-semibold text-accent"
                    onClick={() => {
                      setDetail(suggestion.example ?? "");
                      detailInput.current?.focus();
                    }}
                  >
                    Use and edit example
                  </button>
                </div>
              )}
              <label htmlFor={detailHelpId} className="text-sm font-semibold">
                {suggestion?.question ??
                  (mode === "refine"
                    ? "Adjust instructions"
                    : "Instructions (optional)")}
              </label>
              <textarea
                ref={detailInput}
                id={detailHelpId}
                disabled={busy}
                maxLength={1000}
                value={detail}
                onChange={(event) => setDetail(event.target.value)}
                className="min-h-20 rounded-lg border border-line bg-paper p-3 text-sm"
              />
            </>
          )}
          {error && <InlineAlert>{error}</InlineAlert>}
          <div className="flex flex-wrap justify-end gap-2">
            {mode === "refine" ? (
              <button
                type="button"
                disabled={busy}
                className="min-h-11 rounded-lg border border-line px-3 text-sm font-semibold enabled:active:bg-canvas disabled:opacity-50"
                onClick={() => {
                  setError("");
                  setUpdateNotice("");
                  setMode("review");
                  reviewTitle.current?.focus();
                }}
              >
                Keep current draft
              </button>
            ) : (
              <Dialog.Close asChild>
                <button
                  disabled={busy}
                  className="min-h-11 rounded-lg border border-line px-3 text-sm font-semibold enabled:active:bg-canvas disabled:opacity-50"
                >
                  Cancel
                </button>
              </Dialog.Close>
            )}
            <button
              type="button"
              disabled={
                busy ||
                disabled ||
                locked ||
                (mode === "refine" && !detail.trim())
              }
              onClick={() => void (mode === "review" ? apply() : generate())}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white enabled:active:bg-accent-hover disabled:opacity-50"
            >
              {busy && (
                <LuLoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              )}
              {mode === "review"
                ? busy
                  ? "Saving…"
                  : "Apply suggestion"
                : busy
                  ? "Generating…"
                  : mode === "refine"
                    ? "Update draft"
                    : "Generate suggestion"}
            </button>
          </div>
        </DialogFrame>
      </Dialog.Root>
    </div>
  );
};
