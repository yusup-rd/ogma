"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { LuDownload, LuExternalLink } from "react-icons/lu";
import { jobPdfName } from "@ogma/contracts/jobs";
import { DocumentPaperSkeleton } from "@/components/skeletons/document-paper-skeleton";
import { ActionButton } from "@/components/ui/action-button";
import { InlineAlert } from "@/components/ui/inline-alert";

interface LetterPdfProps {
  title: string;
  text: string;
  pdf: (text: string) => Promise<Blob>;
}

// A fresh instance owns each revision. Never offer an old download during a render.
export const LetterPdf = ({ title, text, pdf }: LetterPdfProps) => {
  const [url, setUrl] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const render = useEffectEvent(() => pdf(text));
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    const frame = requestAnimationFrame(() => {
      void render()
        .then((blob) => {
          if (!active) return;
          if (!blob.size || blob.type.split(";")[0] !== "application/pdf")
            throw new Error();
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attempt]);
  if (failed)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <InlineAlert>
          Couldn’t load the PDF. You can still review the letter below.
        </InlineAlert>
        <ActionButton
          type="button"
          onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        >
          Retry PDF
        </ActionButton>
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {url ? (
        <iframe
          title="Cover letter PDF"
          className="motion-content aspect-210/297 max-h-[60dvh] w-full rounded-lg border border-line bg-preview"
          src={url + "#toolbar=0&view=FitH"}
        />
      ) : (
        <div
          role="status"
          className="aspect-210/297 max-h-[60dvh] w-full overflow-hidden rounded-lg"
        >
          <span className="sr-only">Preparing cover letter PDF…</span>
          <DocumentPaperSkeleton />
        </div>
      )}
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-1">
        {url && (
          <>
            <a
              className="pressable-action inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-medium text-muted hover:bg-canvas active:bg-accent-soft"
              href={url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <LuExternalLink aria-hidden="true" className="size-4" />
              Open PDF
            </a>
            <a
              className="pressable-action inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-accent hover:bg-canvas active:bg-accent-soft"
              href={url}
              download={jobPdfName(title, true)}
            >
              <LuDownload aria-hidden="true" className="size-4" />
              Download PDF
            </a>
          </>
        )}
      </div>
    </div>
  );
};
