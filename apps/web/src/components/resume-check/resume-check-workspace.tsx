"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LuArrowUpRight,
  LuFileText,
  LuShieldCheck,
  LuUpload,
} from "react-icons/lu";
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

const sources = [
  {
    id: "saved",
    title: "Saved resume",
    description: "Choose a resume from your workspace.",
    Icon: LuFileText,
  },
  {
    id: "upload",
    title: "Upload a file",
    description: "Check an existing PDF or Word document.",
    Icon: LuUpload,
  },
] as const;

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
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Resume Check
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          Find common ATS issues and get evidence behind your next edit. Choose
          a saved resume or check a file you already have.
        </p>
      </header>
      <div className="flex flex-col gap-5">
        <div aria-label="Resume source" className="grid grid-cols-2 gap-3">
          {sources.map(({ id, title, description, Icon }) => (
            <button
              type="button"
              key={id}
              aria-pressed={mode === id}
              disabled={busy}
              onClick={() => navigate(id)}
              className={`pressable-action flex min-w-0 items-center gap-3 rounded-2xl border p-4 text-left disabled:opacity-60 sm:items-start sm:gap-4 sm:p-5 ${mode === id ? "border-accent bg-paper ring-1 ring-accent" : "border-line bg-paper hover:border-accent/50"}`}
            >
              <span
                className={`grid size-9 shrink-0 place-items-center rounded-xl sm:size-11 ${mode === id ? "bg-accent-soft text-accent" : "bg-canvas text-muted"}`}
              >
                <Icon aria-hidden="true" className="size-5" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-sm font-semibold sm:text-base">
                  {title}
                </span>
                <span className="hidden text-sm leading-relaxed text-muted sm:block">
                  {description}
                </span>
              </span>
              <LuArrowUpRight
                aria-hidden="true"
                className={`hidden size-4 shrink-0 sm:block ${mode === id ? "text-accent" : "text-muted"}`}
              />
            </button>
          ))}
        </div>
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
              <p role="status" className="text-sm text-muted">
                Loading resumes…
              </p>
            ) : list.data?.length ? (
              <DropdownSelect
                ariaLabel="Resume to check"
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
      <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
        <LuShieldCheck aria-hidden="true" className="size-4 shrink-0" /> You
        control what is sent to AI. A score reflects the checks completed and
        cannot guarantee how an employer’s ATS will read your resume.
      </p>
    </WorkspaceShell>
  );
};
