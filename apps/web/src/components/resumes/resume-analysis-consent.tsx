import * as Dialog from "@radix-ui/react-dialog";
import type { AnalysisConsent } from "@ogma/contracts/resume-report";
import { DialogFrame } from "@/components/ui/dialog-frame";

interface ResumeAnalysisConsentProps {
  consent: AnalysisConsent | null;
  changed: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}
export const ResumeAnalysisConsent = ({
  consent,
  changed,
  busy,
  onClose,
  onConfirm,
}: ResumeAnalysisConsentProps) => {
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
          We’ll check your PDF and ask {consent?.provider} to review selected
          text from this CV. Contact fields and photos are excluded. Your CV
          won’t be changed.
        </Dialog.Description>
        <details className="rounded-xl border border-line bg-canvas p-3">
          <summary className="min-h-10 content-center rounded-md text-sm font-semibold active:bg-accent-soft">
            View text being sent
          </summary>
          <p className="py-2 text-xs text-muted">
            Only the text below is sent. AI reviews up to 20 short parts of your
            CV.
          </p>
          <div className="flex max-h-80 flex-col gap-3 overflow-y-auto">
            {consent?.excerpts.map((excerpt) => (
              <div
                key={excerpt.id}
                className="flex flex-col gap-1 rounded-lg bg-paper p-3"
              >
                <p className="text-xs font-semibold text-muted">
                  {excerpt.section} · {excerpt.field}
                </p>
                <p className="text-sm wrap-anywhere whitespace-pre-wrap">
                  {excerpt.excerpt}
                </p>
              </div>
            ))}
            {!consent?.excerpts.length && (
              <p className="text-sm">
                No eligible text is included in this CV.
              </p>
            )}
          </div>
        </details>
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
