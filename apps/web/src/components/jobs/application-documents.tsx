"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LuDownload, LuLoaderCircle } from "react-icons/lu";
import type { Job } from "@ogma/contracts/jobs";
import { notify } from "@/lib/notifications/notify";
import { jobFailure } from "@/lib/jobs/job-api";
import { ResumeRequestError } from "@/lib/resumes/resume-api";

interface ApplicationDocumentsProps {
  job: Job;
}

export const ApplicationDocuments = ({ job }: ApplicationDocumentsProps) => {
  const snapshot = job.submissions[0];
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const client = useQueryClient();
  useEffect(() => () => activeRequest.current?.abort(), []);
  if (!snapshot) return null;
  return (
    <button
      type="button"
      disabled={busy}
      aria-busy={busy}
      aria-label={`Download resume for ${job.role}`}
      title={`Download ${snapshot.resumeTitle} as PDF`}
      className="pressable-action inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-accent hover:bg-accent-soft disabled:opacity-60"
      onClick={async () => {
        if (activeRequest.current) return;
        const request = new AbortController();
        activeRequest.current = request;
        setBusy(true);
        try {
          const response = await fetch(
            `/api/jobs/${job.id}/submissions/${snapshot.id}/export/pdf`,
            {
              cache: "no-store",
              signal: AbortSignal.any([
                request.signal,
                AbortSignal.timeout(70000),
              ]),
            },
          );
          if (!response.ok) throw new ResumeRequestError(response.status);
          const blob = await response.blob();
          if (request.signal.aborted) return;
          const url = URL.createObjectURL(blob),
            link = document.createElement("a");
          link.href = url;
          link.download = "resume.pdf";
          document.body.append(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          notify.success("Resume download started");
        } catch (failure) {
          if (request.signal.aborted) return;
          if (failure instanceof ResumeRequestError && failure.status === 401) {
            await jobFailure(failure, client);
            return;
          }
          notify.error("Couldn’t download resume");
        } finally {
          activeRequest.current = null;
          setBusy(false);
        }
      }}
    >
      {busy ? (
        <LuLoaderCircle
          aria-hidden="true"
          className="size-4 animate-spin motion-reduce:animate-none"
        />
      ) : (
        <LuDownload aria-hidden="true" className="size-4" />
      )}
      Resume
    </button>
  );
};
