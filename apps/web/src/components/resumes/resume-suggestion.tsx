import { useEffect, useId, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { LuLoaderCircle } from "react-icons/lu";
import { useQueryClient } from "@tanstack/react-query";
import { savedResumeSchema } from "@ogma/contracts/resume-workspace";
import {
  rewritePreviewSchema,
  rewriteSuggestionSchema,
  type RewritePreview,
  type RewriteSuggestion,
} from "@ogma/contracts/resume-suggestions";
import { requestResume, ResumeRequestError } from "@/lib/resumes/resume-api";
import { cacheResumeSummary } from "@/lib/queries/resume-queries";
import { queryKeys } from "@/lib/queries/query-keys";
import { DialogFrame } from "@/components/ui/dialog-frame";
import { Disclosure } from "@/components/ui/disclosure";
import { InlineAlert } from "@/components/ui/inline-alert";

interface ResumeSuggestionProps {
  resumeId: string;
  reportId: string;
  checkId: string;
  disabled: boolean;
  beforeRun: () => Promise<number | null>;
  onApplied: () => void;
}
export const ResumeSuggestion = ({
  resumeId,
  reportId,
  checkId,
  disabled,
  beforeRun,
  onApplied,
}: ResumeSuggestionProps) => {
  const client = useQueryClient();
  const detailHelpId = useId();
  const opener = useRef<HTMLButtonElement | null>(null);
  const primaryAction = useRef<HTMLButtonElement>(null);
  const focusNewQuestion = useRef(false);
  const focusInlineResult = useRef(false);
  const detailInput = useRef<HTMLTextAreaElement>(null);
  const suggestionContainer = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<RewritePreview | null>(null);
  const [suggestion, setSuggestion] = useState<RewriteSuggestion | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [detail, setDetail] = useState("");
  const [regenerating, setRegenerating] = useState(false);
  const [expired, setExpired] = useState(false);
  const reviewing = Boolean(suggestion?.replacement) && !regenerating;
  const showDetailForm = Boolean(suggestion);
  const base = `/${resumeId}/analysis-runs/${reportId}`;
  useEffect(() => {
    if (!focusInlineResult.current || busy || open) return;
    focusInlineResult.current = false;
    const target = suggestion?.replacement
      ? primaryAction.current
      : detailInput.current;
    target?.focus();
  }, [suggestion, busy, open]);
  const message = (cause: unknown) =>
    cause instanceof ResumeRequestError && cause.status === 409
      ? "Your resume or AI settings changed. Close this dialog and run Resume Check again."
      : "Couldn’t prepare or apply this suggestion. Try again, or edit the passage in Content.";
  const prepare = async (button: HTMLButtonElement) => {
    opener.current = button;
    focusNewQuestion.current = false;
    setBusy(true);
    setError("");
    try {
      if ((await beforeRun()) === null) {
        setError(
          "Couldn’t confirm the saved resume. Check its save status and try again. Your answer is still here.",
        );
        return;
      }
      setPreview(
        await requestResume(
          `${base}/suggestion-preview`,
          rewritePreviewSchema,
          { method: "POST", body: { checkId } },
        ),
      );
      setRegenerating(true);
      setOpen(true);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };
  const generate = async () => {
    if (!preview) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const revision = await beforeRun();
      if (revision === null) {
        setError(
          "Couldn’t confirm the saved resume. Check its save status and try again. Your answer is still here.",
        );
        return;
      }
      if (revision !== preview.expectedRevision) {
        setError(
          "Your resume changed. Close this dialog and run Resume Check again.",
        );
        return;
      }
      const next = await requestResume(
        `${base}/suggestions`,
        rewriteSuggestionSchema,
        {
          method: "POST",
          body: { checkId, fingerprint: preview.fingerprint, detail },
        },
      );
      focusInlineResult.current = !open;
      setSuggestion(next);
      if (!next.replacement && detail.trim()) {
        setNotice(
          "AI didn’t return a verified rewrite. Your answer is still here; you can adjust it and try again.",
        );
      }
      setExpired(false);
      focusNewQuestion.current = !next.replacement && Boolean(next.question);
      setRegenerating(false);
      setOpen(false);
    } catch (cause) {
      setError(message(cause));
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
        // The write is already committed. Reloading reconciles server state
        // even if updating this page's disposable query cache fails.
      }
      setOpen(false);
      onApplied();
    } catch (cause) {
      if (cause instanceof ResumeRequestError && cause.status === 410) {
        setSuggestion(null);
        setExpired(true);
        setOpen(false);
        setError("This suggestion expired. Generate another suggestion.");
      } else setError(message(cause));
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
      {suggestion?.replacement ? (
        <>
          <p className="text-sm font-semibold">AI draft</p>
          <p className="rounded-xl border border-line bg-canvas p-3 text-sm leading-relaxed whitespace-pre-wrap">
            {suggestion.replacement}
          </p>
          {suggestion.reviewNote && (
            <p
              role="status"
              className="rounded-lg bg-warning-soft p-3 text-sm leading-relaxed text-warning"
            >
              {suggestion.reviewNote}
            </p>
          )}
          <button
            ref={primaryAction}
            type="button"
            disabled={disabled || busy}
            onClick={(event) => {
              opener.current = event.currentTarget;
              focusNewQuestion.current = false;
              setError("");
              setRegenerating(false);
              setOpen(true);
            }}
            className="min-h-11 self-start rounded-lg bg-accent px-3 text-sm font-semibold text-white active:bg-accent-hover disabled:opacity-50"
          >
            Use suggested
          </button>
        </>
      ) : !showDetailForm ? (
        <>
          <button
            ref={primaryAction}
            type="button"
            disabled={disabled || busy}
            onClick={(event) => void prepare(event.currentTarget)}
            className="inline-flex min-h-11 items-center gap-2 self-start rounded-lg border border-line px-3 text-sm font-semibold text-accent active:bg-accent-soft disabled:opacity-50"
          >
            {busy && (
              <LuLoaderCircle
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
            )}
            {expired ? "Generate another suggestion" : "Suggest a fix with AI"}
          </button>
        </>
      ) : null}
      {showDetailForm && suggestion && (
        <form
          aria-label="AI draft instructions"
          aria-busy={busy}
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && !disabled) void generate();
          }}
          className="flex flex-col gap-3 text-sm"
        >
          {suggestion.explanation && (
            <p className="leading-relaxed">{suggestion.explanation}</p>
          )}
          {notice && (
            <p
              role="status"
              className="rounded-lg bg-accent-soft p-3 text-sm leading-relaxed"
            >
              {notice}
            </p>
          )}
          {suggestion.example && (
            <div className="flex flex-col gap-2 rounded-xl bg-canvas p-3 text-sm leading-relaxed">
              <p className="font-medium">Example you can adapt</p>
              <p>{suggestion.example}</p>
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => {
                  setDetail(suggestion.example ?? "");
                  detailInput.current?.focus();
                }}
                className="min-h-10 self-start rounded-md px-2 text-sm font-semibold text-accent active:bg-accent-soft disabled:opacity-50"
              >
                Use and edit example
              </button>
            </div>
          )}
          <label className="flex flex-col gap-2">
            {suggestion.replacement && (
              <span className="text-xs text-muted">
                Add instructions for another draft
              </span>
            )}
            <span className="font-semibold">
              {suggestion.question ?? "Your instructions (optional)"}
            </span>
            <textarea
              ref={detailInput}
              value={detail}
              maxLength={1000}
              aria-describedby={detailHelpId}
              disabled={busy || disabled}
              onChange={(event) => setDetail(event.currentTarget.value)}
              className="min-h-24 rounded-lg border border-line bg-paper p-3 disabled:opacity-50"
            />
          </label>
          <p id={detailHelpId} className="text-xs text-muted">
            Tell AI what to change, add details, or ask for an example. You’ll
            review the draft before changing your CV.
          </p>
          <button
            ref={suggestion.replacement ? undefined : primaryAction}
            type="submit"
            disabled={disabled || busy}
            className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-lg bg-accent px-4 text-sm font-semibold text-white active:bg-accent-hover disabled:opacity-50"
          >
            {busy && (
              <LuLoaderCircle
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
            )}
            {busy
              ? "Generating suggestion…"
              : suggestion.replacement
                ? "Generate new suggestion"
                : "Generate suggestion"}
          </button>
        </form>
      )}
      {disabled && (
        <p className="text-xs text-muted">
          Save any edits and run Resume Check again before using suggestions.
        </p>
      )}
      {error && !open && <InlineAlert>{error}</InlineAlert>}
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogFrame
          size="xl"
          contentProps={{
            onCloseAutoFocus: (event) => {
              const candidates = [
                focusNewQuestion.current ? detailInput.current : null,
                opener.current,
                primaryAction.current,
                suggestionContainer.current,
              ];
              const target = candidates.find(
                (node) =>
                  node?.isConnected &&
                  !node.matches(":disabled, [hidden], [aria-disabled=true]") &&
                  !node.closest("[hidden], [inert]") &&
                  node.getClientRects().length > 0,
              );
              if (target) {
                event.preventDefault();
                target.focus();
              }
              focusNewQuestion.current = false;
            },
          }}
        >
          <Dialog.Title className="text-xl font-semibold">
            {reviewing ? "Use this draft?" : "Suggest a fix with AI?"}
          </Dialog.Title>
          <Dialog.Description className="text-sm leading-relaxed text-muted">
            {reviewing
              ? "Only this sentence or bullet will change. A checkpoint will let you restore the previous version. Run Resume Check again when you’re ready."
              : "AI will use the passage and context below to suggest clearer wording. No changes are made until you approve them."}
          </Dialog.Description>
          {reviewing && suggestion?.reviewNote && (
            <p
              role="status"
              className="rounded-xl bg-warning-soft p-3 text-sm text-warning"
            >
              {suggestion.reviewNote}
            </p>
          )}
          <div className="flex flex-col gap-2">
            <h4 className="text-sm font-semibold">Before</h4>
            <p className="rounded-xl border border-line bg-canvas p-3 text-sm whitespace-pre-wrap">
              {reviewing ? suggestion?.before : preview?.before}
            </p>
          </div>
          {reviewing ? (
            <div className="flex flex-col gap-2">
              <h4 className="text-sm font-semibold">After</h4>
              <p className="rounded-xl border border-line bg-success-soft p-3 text-sm whitespace-pre-wrap">
                {suggestion?.replacement}
              </p>
            </div>
          ) : (
            <>
              <label className="flex flex-col gap-2 text-sm">
                <span className="font-semibold">Instructions (optional)</span>
                <textarea
                  value={detail}
                  maxLength={1000}
                  disabled={busy}
                  onChange={(event) => setDetail(event.currentTarget.value)}
                  className="min-h-24 rounded-lg border border-line bg-paper p-3 disabled:opacity-50"
                />
                <span className="text-xs text-muted">
                  Tell AI what you want changed. You’ll review its draft before
                  applying it.
                </span>
              </label>
              <Disclosure title="Context sent to AI">
                <p className="text-sm whitespace-pre-wrap">
                  {preview?.context}
                </p>
              </Disclosure>
            </>
          )}
          {disabled && (
            <p role="status" className="text-sm text-warning">
              The resume changed. Run Resume Check again before using this
              suggestion.
            </p>
          )}
          {error && <InlineAlert>{error}</InlineAlert>}
          <div className="flex flex-wrap justify-end gap-2">
            <Dialog.Close asChild>
              <button
                type="button"
                disabled={busy}
                className="min-h-11 rounded-lg border border-line px-3 text-sm font-semibold active:bg-canvas disabled:opacity-50"
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              disabled={busy || disabled}
              onClick={() => void (reviewing ? apply() : generate())}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-white active:bg-accent-hover disabled:opacity-50"
            >
              {busy && (
                <LuLoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              )}
              {reviewing ? "Apply suggestion" : "Generate suggestion"}
            </button>
          </div>
        </DialogFrame>
      </Dialog.Root>
    </div>
  );
};
