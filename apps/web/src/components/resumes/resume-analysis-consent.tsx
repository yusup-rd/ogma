import * as Dialog from "@radix-ui/react-dialog";
import type { AnalysisConsent } from "@ogma/contracts/resume-report";
import { Disclosure } from "@/components/ui/disclosure";
import { DialogFrame } from "@/components/ui/dialog-frame";

interface ResumeAnalysisConsentProps {
  consent: AnalysisConsent | null;
  uploaded?: boolean;
  changed: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}
export const ResumeAnalysisConsent = ({
  consent,
  uploaded = false,
  changed,
  busy,
  onClose,
  onConfirm,
}: ResumeAnalysisConsentProps) => {
  const entries =
    consent?.excerpts.filter(
      (excerpt) => excerpt.context !== undefined || !excerpt.contextId,
    ) ?? [];
  return (
    <Dialog.Root
      open={Boolean(consent)}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogFrame
        size="xl"
        contentProps={{
          onCloseAutoFocus: (event) => {
            event.preventDefault();
            const trigger = document.querySelector<HTMLButtonElement>(
              "[data-resume-check-start]",
            );
            if (trigger && !trigger.disabled) trigger.focus();
            else
              document
                .querySelector<HTMLElement>("[data-resume-check-progress]")
                ?.focus();
          },
        }}
      >
        <Dialog.Title className="text-xl font-semibold">
          Run Resume Check with AI?
        </Dialog.Title>
        <Dialog.Description className="text-sm leading-relaxed text-muted">
          {uploaded
            ? "AI will review the extracted passages below. Unclassified text may include contact details; review the text before sending. Your file won't be changed."
            : "AI will review your resume's writing. Contact fields and photos are excluded. Your CV won't be changed."}
        </Dialog.Description>
        <Disclosure title="View text being sent" className="bg-canvas">
          <p className="pb-3 text-xs text-muted">
            This is the text AI will review.
          </p>
          <div className="flex max-h-80 flex-col gap-3 overflow-y-auto">
            {entries.map((excerpt) => (
              <div
                key={excerpt.id}
                className="flex flex-col gap-1 rounded-lg bg-paper p-3"
              >
                <p className="text-xs font-semibold text-muted">
                  {excerpt.label ??
                    excerpt.section[0].toUpperCase() + excerpt.section.slice(1)}
                </p>
                <p className="text-sm wrap-anywhere whitespace-pre-wrap">
                  {excerpt.context ?? excerpt.excerpt}
                </p>
              </div>
            ))}
            {!consent?.excerpts.length && (
              <p className="text-sm">
                No eligible text is included in this CV.
              </p>
            )}
          </div>
        </Disclosure>
        {changed && (
          <p role="status" className="text-sm text-accent">
            The draft changed. Close this dialog and review a fresh selection
            before running the check.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold active:bg-canvas"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={
              busy || changed || !consent?.available || !consent.excerpts.length
            }
            onClick={onConfirm}
            className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-hover active:bg-accent-hover disabled:opacity-50"
          >
            Run Resume Check
          </button>
        </div>
      </DialogFrame>
    </Dialog.Root>
  );
};
