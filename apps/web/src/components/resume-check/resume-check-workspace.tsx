"use client";

import { Skeleton, SkeletonRegion } from "@/components/skeletons/skeleton";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ResumeCheckHeader,
  ResumeCheckPrivacy,
  ResumeSourceCards,
} from "./resume-check-source";
import { uploadCheckReviewSchema } from "@ogma/contracts/resume-upload-check";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { ImportUploadPanel } from "@/components/imports/import-upload-panel";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { InlineAlert } from "@/components/ui/inline-alert";
import { RetryNotice } from "@/components/ui/retry-notice";
import { resumeListQuery } from "@/lib/queries/resume-queries";
import { queryKeys } from "@/lib/queries/query-keys";
import { uploadedReviewQuery } from "@/lib/queries/resume-report-queries";
import { requestUploadCheck } from "@/lib/resumes/upload-check-api";
import { ResumeRequestError } from "@/lib/resumes/resume-api";
import { SavedResumeCheck } from "./saved-resume-check";
import { UploadedResumeCheck } from "./uploaded-resume-check";

export const ResumeCheckWorkspace = () => {
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const list = useQuery(resumeListQuery(false));
  const mode = params.get("source") === "upload" ? "upload" : "saved";
  const resumeId = params.get("resume") ?? "";
  const uploadId = params.get("upload") ?? "";
  const uploaded = useQuery({
    ...uploadedReviewQuery(uploadId),
    enabled: mode === "upload" && Boolean(uploadId),
  });
  const fileInputId = useId();
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const reading = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const navigate = (next: "saved" | "upload", id?: string) => {
    const search = new URLSearchParams(params.toString());
    search.set("source", next);
    if (id) search.set(next === "saved" ? "resume" : "upload", id);
    window.history.replaceState(null, "", `/resume-check?${search}`);
    setError("");
  };
  const read = async (file: File) => {
    if (reading.current) return;
    if (
      !file.size ||
      file.size > 1024 * 1024 ||
      !/\.(pdf|docx)$/i.test(file.name)
    ) {
      setError("Choose a PDF or DOCX file up to 1 MB.");
      return;
    }
    reading.current = true;
    controller.current = new AbortController();
    setBusy(true);
    setFileName(file.name);
    setError("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const review = await requestUploadCheck(
        "",
        uploadCheckReviewSchema,
        {
          method: "POST",
          body: {
            name: file.name.slice(0, 160),
            format: file.name.toLowerCase().endsWith(".pdf") ? "pdf" : "docx",
            base64: btoa(binary),
          },
        },
        controller.current.signal,
      );
      client.setQueryData(queryKeys.uploadedReview(review.id), review);
      navigate("upload", review.id);
    } catch (cause) {
      if (controller.current.signal.aborted) return;
      if (cause instanceof ResumeRequestError && cause.status === 401) {
        await client.cancelQueries();
        client.clear();
        router.replace("/");
      } else
        setError(
          "Couldn’t read this file. Try an unencrypted PDF or DOCX up to 1 MB and 30 PDF pages. Your previous check remains available.",
        );
    } finally {
      reading.current = false;
      setBusy(false);
    }
  };
  return (
    <WorkspaceShell active="resume-check">
      <ResumeCheckHeader />
      <div className="flex flex-col gap-5">
        <ResumeSourceCards mode={mode} disabled={busy} onSelect={navigate} />
        {mode === "saved" ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-line bg-paper p-5">
            <h2 className="text-sm font-semibold">Choose a saved resume</h2>
            {list.isError && (
              <RetryNotice
                message="Couldn’t refresh your resumes."
                actionLabel="Refresh"
                onRetry={() => void list.refetch()}
              />
            )}
            {list.isPending ? (
              <SkeletonRegion label="Loading resumes…">
                <Skeleton className="h-11 w-full rounded-lg md:h-10" />
              </SkeletonRegion>
            ) : list.data?.length ? (
              <DropdownSelect
                ariaLabel="Resume to check"
                triggerClassName="max-md:min-h-11"
                placeholder="Choose a resume…"
                value={resumeId}
                onValueChange={(id) => navigate("saved", id)}
                options={list.data.map((resume) => ({
                  value: resume.id,
                  label: resume.title,
                  suffix: (
                    <span className="text-xs text-muted">
                      Revision {resume.draftRevision}
                    </span>
                  ),
                }))}
              />
            ) : (
              !list.isError && (
                <p className="text-sm text-muted">
                  Your saved resumes will appear here. Choose Upload a file
                  above to check an existing CV.
                </p>
              )
            )}
            <p className="text-xs leading-relaxed text-muted">
              Checks use the latest saved version. Reports are shared with
              Resume Check in the editor.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <ImportUploadPanel
              variant="compact"
              fileInputId={fileInputId}
              busy={busy}
              dragging={dragging}
              fileName={fileName}
              uploadedFileName={uploaded.data?.name}
              onDraggingChange={setDragging}
              onFile={(file) => void read(file)}
            />
            {error && <InlineAlert>{error}</InlineAlert>}
          </div>
        )}
      </div>
      {mode === "saved" && resumeId && (
        <SavedResumeCheck key={resumeId} id={resumeId} />
      )}
      {mode === "upload" && uploadId && (
        <UploadedResumeCheck key={uploadId} id={uploadId} />
      )}
      <ResumeCheckPrivacy />
    </WorkspaceShell>
  );
};
