"use client";

import { useState } from "react";
import { LuSparkles } from "react-icons/lu";
import { ActionButton } from "@/components/ui/action-button";
import { Disclosure } from "@/components/ui/disclosure";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { ResizableTextarea } from "@/components/ui/form-fields";
import { formatNumber } from "@/lib/formatUtil";
import { LetterPdf, type useLetterPdfQueue } from "./letter-pdf";

interface LetterReviewProps {
  title: string;
  text: string;
  previous: string;
  busy: boolean;
  readOnly: boolean;
  saved: boolean;
  onSave: (text: string) => void;
  onAdjust: (
    text: string,
    instructions: string,
    passage: number | null,
  ) => void;
  pdf: (text: string) => Promise<Blob>;
  onDiscard: () => void;
  queue: ReturnType<typeof useLetterPdfQueue>;
  manual?: string;
  onManualChange: (text?: string) => void;
}

export const LetterReview = ({
  title,
  text,
  previous,
  busy,
  readOnly,
  saved,
  onSave,
  onAdjust,
  pdf,
  onDiscard,
  manual,
  onManualChange,
  queue,
}: LetterReviewProps) => {
  const locked = busy || readOnly;
  const [source, setSource] = useState(text);
  const draft = manual ?? text;
  const [preview, setPreview] = useState(text);
  const [instructions, setInstructions] = useState("");
  const [scope, setScope] = useState("all");
  if (source !== text) {
    setSource(text);

    setPreview(text);
    setScope("all");
  }
  const edited = draft !== text;
  const dirty = edited || !saved;

  const paragraphs = draft.trim().split(/\n\s*\n/u);
  const selected = scope === "all" ? null : Number(scope);
  const before = previous;
  const valid = Boolean(draft.trim()) && draft.length <= 6000;
  return (
    <section
      aria-label="Cover letter review"
      className="flex min-w-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold wrap-anywhere">
          Cover letter · {title}
        </h3>
        <span role="status" className="text-xs font-medium text-muted">
          {dirty ? "Review before saving" : "Saved with application"}
        </span>
      </div>
      {preview === draft ? (
        <LetterPdf
          key={preview}
          title={title}
          text={preview}
          pdf={pdf}
          queue={queue}
        />
      ) : (
        <div className="flex flex-col gap-1">
          <div className="aspect-210/297 max-h-[60dvh] w-full overflow-y-auto rounded-lg border border-line bg-paper p-4 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
            {draft || "Enter letter text to preview it."}
          </div>
          <ActionButton
            type="button"
            disabled={!valid || locked}
            onClick={() => setPreview(draft)}
          >
            Preview edited PDF
          </ActionButton>
        </div>
      )}
      {before && before !== text && !saved && (
        <div className="motion-content flex max-h-80 flex-col gap-3 overflow-y-auto rounded-xl border border-line p-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
          <h4 className="font-semibold text-muted">Before</h4>
          <p className="text-muted">{before}</p>
          <h4 className="font-semibold text-accent">AI suggestion</h4>
          <p>{text}</p>
        </div>
      )}
      <Disclosure title="Adjust with AI">
        <div className="flex flex-col gap-3 text-sm">
          <DropdownSelect
            ariaLabel="Part to adjust"
            value={scope}
            disabled={locked || !valid}
            onValueChange={setScope}
            options={[
              { value: "all", label: "Whole letter" },
              ...paragraphs.map((p, index) => ({
                value: String(index),
                label:
                  formatNumber(index + 1) +
                  " · " +
                  p.slice(0, 32) +
                  (p.length > 32 ? "…" : ""),
              })),
            ]}
          />
          {selected !== null && (
            <p className="motion-content leading-relaxed wrap-anywhere whitespace-pre-wrap text-muted">
              {paragraphs[selected]}
            </p>
          )}
          <label className="flex flex-col gap-1.5 font-medium">
            Instructions
            <ResizableTextarea
              className="text-base md:text-sm"
              maxLength={1200}
              disabled={locked}
              value={instructions}
              placeholder="Make the opening warmer and more concise."
              onChange={(event) => setInstructions(event.target.value)}
            />
          </label>
          <p className="text-xs leading-relaxed text-muted">
            AI will receive the current letter, your instructions and the
            reviewed job and CV details. You can review changes before saving.
          </p>
          <ActionButton
            type="button"
            disabled={locked || !valid || !instructions.trim()}
            onClick={() =>
              onAdjust(draft.trim(), instructions.trim(), selected)
            }
          >
            <LuSparkles aria-hidden="true" className="size-4" />
            Suggest changes
          </ActionButton>
        </div>
      </Disclosure>
      <Disclosure title="Review and edit text">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Letter including greeting and closing
          <ResizableTextarea
            value={draft}
            maxLength={6000}
            disabled={locked}
            rows={10}
            className="text-base md:text-sm"
            onChange={(event) => {
              onManualChange(
                event.target.value === text ? undefined : event.target.value,
              );
              setScope("all");
            }}
          />
          <span className="text-xs font-normal text-muted">
            Your name and contact details come from the selected CV.
          </span>
        </label>
      </Disclosure>
      {dirty && (
        <div className="flex flex-wrap justify-end gap-2">
          <ActionButton
            type="button"
            disabled={busy}
            onClick={() => {
              if (edited) {
                onManualChange(undefined);

                setPreview(text);
                setScope("all");
              } else onDiscard();
            }}
          >
            {edited
              ? "Undo edits"
              : previous
                ? "Keep previous"
                : "Discard draft"}
          </ActionButton>
          <ActionButton
            type="button"
            variant="primary"
            disabled={locked || !valid}
            onClick={() => onSave(draft.trim())}
          >
            Approve and save
          </ActionButton>
        </div>
      )}
    </section>
  );
};
