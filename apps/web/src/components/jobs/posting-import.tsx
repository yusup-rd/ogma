"use client";

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import type { JobDetails } from "@ogma/contracts/jobs";
import { ActionButton } from "@/components/ui/action-button";
import { jobFailure, JobRequestError, requestJobs } from "@/lib/jobs/job-api";

interface PostingImportProps {
  details: JobDetails;
  automatic: boolean;
  onChange: (next: JobDetails) => void;
  onPendingChange?: (pending: boolean) => void;
}
const schema = z.object({
  company: z.string().max(200).optional(),
  role: z.string().max(200).optional(),
  description: z.string().max(50000),
});
const fields = ["company", "role", "description"] as const;
const labels = {
  company: "company",
  role: "role",
  description: "job description",
};
export const PostingImport = ({
  details,
  automatic,
  onChange,
  onPendingChange,
}: PostingImportProps) => {
  const client = useQueryClient();
  const [busy, setBusy] = useState(automatic);
  const [status, setStatus] = useState<
    | "idle"
    | "imported"
    | "failed"
    | "unavailable"
    | "refresh-failed"
    | "cancelled"
    | "kept"
    | "expired"
  >("idle");
  const [hasImported, setHasImported] = useState(false);
  const [replacement, setReplacement] = useState<z.infer<typeof schema>>();
  const request = useRef<AbortController | null>(null);
  const url = details.postingUrl.trim();
  // Block submission during the debounce as well as the request itself.
  useLayoutEffect(() => {
    if (!busy || !url || !onPendingChange) return;
    onPendingChange(true);
    return () => onPendingChange(false);
  }, [busy, url, onPendingChange]);
  // Invalidate responses as soon as the draft is replaced or unmounted.
  useLayoutEffect(() => () => request.current?.abort(), []);
  const apply = (data: z.infer<typeof schema>, replace: boolean) => {
    const next = { ...details };
    let conflict = false;
    for (const key of fields) {
      const value = data[key]?.trim();
      if (!value || value === next[key]) continue;
      if (!replace && next[key].trim()) {
        conflict = true;
        continue;
      }
      next[key] = value;
    }
    if (fields.some((k) => next[k] !== details[k])) onChange(next);
    setReplacement(conflict ? data : undefined);
    setHasImported(true);
    setStatus("imported");
  };
  const applyLatest = useEffectEvent((data: z.infer<typeof schema>) =>
    apply(data, false),
  );
  const read = useEffectEvent(async (signal: AbortSignal) => {
    setReplacement(undefined);
    try {
      const result = await requestJobs(
        "/posting",
        schema,
        { method: "POST", body: { postingUrl: url } },
        signal,
      );
      if (!signal.aborted) applyLatest(result);
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof JobRequestError && error.status === 401) {
        setStatus("expired");
        await jobFailure(error, client);
      } else if (error instanceof JobRequestError && error.status === 400) {
        setStatus(hasImported ? "refresh-failed" : "failed");
      } else {
        setStatus("unavailable");
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url || (!automatic && !attempt)) return;
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(
      () => {
        if (!controller.signal.aborted) void read(controller.signal);
      },
      attempt ? 0 : 500,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, automatic, attempt]);
  if (!url)
    return (
      <p className="col-span-full text-xs text-muted">
        Paste a public job link to fill in the details, or enter them below.
      </p>
    );
  const missing = fields
    .filter((key) => !details[key].trim())
    .map((key) => labels[key]);
  const guidance = missing.length
    ? "Please fill in the missing details below (" + missing.join(", ") + ")."
    : "Please review the details below.";
  const messages = {
    idle: "",
    unavailable:
      "Posting import is temporarily unavailable. Try again shortly. Your entries are unchanged.",
    imported: replacement
      ? "Some details differ. We kept your entries."
      : missing.length
        ? guidance
        : "Job details filled in. Please review them below.",
    failed:
      missing.length === fields.length
        ? "We couldn’t read this posting. Please enter the job details below."
        : "We couldn’t verify this link. " + guidance,
    "refresh-failed":
      missing.length === fields.length
        ? "We couldn’t refresh this posting. Try again or enter the job details below."
        : "We couldn’t refresh the posting. Your details are unchanged. " +
          guidance,
    cancelled: "Import cancelled.",
    kept: "Kept your entries.",
    expired: "Your session expired. Sign in again to continue.",
  };
  return (
    <>
      {!replacement && (
        <ActionButton
          type="button"
          className="w-full sm:ml-2 sm:w-auto"
          onClick={() => {
            if (busy) {
              request.current?.abort();
              setBusy(false);
              setStatus("cancelled");
            } else {
              setBusy(true);
              setAttempt((n) => n + 1);
            }
          }}
        >
          {busy
            ? "Cancel import"
            : hasImported
              ? "Refresh posting"
              : status !== "idle"
                ? "Try again"
                : "Read posting"}
        </ActionButton>
      )}
      <p
        role="status"
        className="col-span-full text-sm text-muted empty:hidden"
      >
        {busy ? "Reading the posting…" : messages[status]}
      </p>
      {replacement && (
        <div className="col-span-full flex min-w-0 flex-col gap-2 text-sm">
          <p className="max-h-48 overflow-auto wrap-anywhere whitespace-pre-wrap">
            {fields
              .map((k) => replacement[k])
              .filter(Boolean)
              .join("\n")}
          </p>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              type="button"
              onClick={() => apply(replacement, true)}
            >
              Use posting details
            </ActionButton>
            <ActionButton
              type="button"
              onClick={() => {
                setReplacement(undefined);
                setStatus("kept");
              }}
            >
              Keep my entries
            </ActionButton>
          </div>
        </div>
      )}
    </>
  );
};
