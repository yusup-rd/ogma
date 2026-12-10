import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useQueryClient } from "@tanstack/react-query";
import {
  savedResumeSchema,
  type SavedResume,
} from "@ogma/contracts/resume-workspace";
import {
  openingVerbDraftSchema,
  type OpeningVerbDraft,
} from "@ogma/contracts/resume-suggestions";
import { ActionButton } from "@/components/ui/action-button";
import { DialogFrame } from "@/components/ui/dialog-frame";
import { requestResume, ResumeRequestError } from "@/lib/resumes/resume-api";
import { cacheAppliedSuggestion } from "@/lib/queries/resume-queries";

interface OpeningVerbFixProps {
  resumeId: string;
  runId: string;
  checkId: string;
  revision: number;
  disabled: boolean;
  beforeRun: () => Promise<number | null>;
  onApplied: (saved: SavedResume) => void;
}
export const OpeningVerbFix = ({
  resumeId,
  runId,
  checkId,
  revision,
  disabled,
  beforeRun,
  onApplied,
}: OpeningVerbFixProps) => {
  const client = useQueryClient();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<OpeningVerbDraft | null>(null);
  const [notice, setNotice] = useState("");
  const [finished, setFinished] = useState<number | null>(null);
  const run = async (apply: boolean) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    try {
      const expectedRevision = apply ? draft?.expectedRevision : revision;
      if (!expectedRevision || (await beforeRun()) !== expectedRevision) {
        setOpen(false);
        setNotice("Your resume changed. Try again with the saved version.");
        return;
      }
      if (apply && draft?.id) {
        const saved = await requestResume(
          `/${resumeId}/suggestions/${draft.id}/apply`,
          savedResumeSchema,
          { method: "POST", body: { expectedRevision } },
        );
        await cacheAppliedSuggestion(client, saved);
        setFinished(saved.draftRevision);
        setNotice(
          `Updated ${draft.changes.length} opening ${draft.changes.length === 1 ? "verb" : "verbs"}. You can restore the previous wording in History.`,
        );
        setOpen(false);
        onApplied(saved);
      } else {
        const next = await requestResume(
          `/${resumeId}/analysis-runs/${runId}/opening-verbs`,
          openingVerbDraftSchema,
          { method: "POST", body: { expectedRevision, checkId } },
        );
        if (next.id) {
          setDraft(next);
          setOpen(true);
        } else
          setNotice(
            "No changes suggested for the passages that still match this report.",
          );
      }
    } catch (error) {
      if (
        error instanceof ResumeRequestError &&
        [409, 410].includes(error.status)
      ) {
        setOpen(false);
        setNotice("This draft is out of date. Generate fresh suggestions.");
      } else setNotice("Could not complete the request. Try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-muted">
        AI will review the matching passages shown above. You can apply the verb
        changes together.
      </p>
      <ActionButton
        variant="primary"
        disabled={disabled || busy || finished === revision}
        onClick={() => void run(false)}
      >
        {busy && !draft ? "Finding alternatives…" : "Fix opening verbs"}
      </ActionButton>
      {!draft && <p role="status">{notice}</p>}
      <Dialog.Root
        open={open}
        onOpenChange={(open) => {
          if (!open && !pending.current) {
            setOpen(false);
            setNotice("");
          }
        }}
      >
        {draft && (
          <DialogFrame
            size="lg"
            contentProps={{ onCloseAutoFocus: () => setDraft(null) }}
          >
            <Dialog.Title className="text-lg font-semibold">
              Review opening verbs
            </Dialog.Title>
            <Dialog.Description>
              Only the first word of each passage will change. Applying saves
              all edits in one revision.
            </Dialog.Description>
            <ul className="flex flex-col gap-3">
              {draft.changes.map((change, index) => (
                <li key={index}>
                  <del>{change.before.split(/\b/u)[0]}</del>{" "}
                  <strong>{change.after.split(/\b/u)[0]}</strong>
                  {change.before.replace(/^[a-z]+/iu, "")}
                </li>
              ))}
            </ul>
            {notice && <p role="status">{notice}</p>}
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <ActionButton disabled={busy}>Cancel</ActionButton>
              </Dialog.Close>
              <ActionButton
                variant="primary"
                disabled={busy || disabled}
                onClick={() => void run(true)}
              >
                {busy ? "Saving…" : "Apply changes"}
              </ActionButton>
            </div>
          </DialogFrame>
        )}
      </Dialog.Root>
    </div>
  );
};
