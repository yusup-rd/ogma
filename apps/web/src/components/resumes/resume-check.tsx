"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  analysisConsentSchema,
  reportSchema,
  type AnalysisConsent,
  type EvidenceAnchor,
  type ReportEnvelope,
} from "@ogma/contracts/resume-report";
import { requestResume, ResumeRequestError } from "@/lib/resumes/resume-api";
import { requestUploadCheck } from "@/lib/resumes/upload-check-api";
import {
  resumeReportQuery,
  uploadedReportQuery,
} from "@/lib/queries/resume-report-queries";
import { formatReportDateTime } from "@/lib/formatUtil";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ResumeReportView } from "./resume-report";
import { ResumeAnalysisConsent } from "./resume-analysis-consent";
import { ResumeCheckProgress } from "./resume-check-progress";

import type { SavedResume } from "@ogma/contracts/resume-workspace";

interface ResumeCheckProps {
  resumeId: string;
  uploadId?: string;
  standalone?: boolean;
  documentKey: string;
  dirty: boolean;
  locked: boolean;
  savedRevision: number;
  savedDocumentKey: string;
  beforeRun: () => Promise<number | null>;
  onConflict: () => void;
  onLocate: (anchor: EvidenceAnchor) => void;
  onApplied: (saved: SavedResume) => void;
}

const ResumeCheck = ({
  resumeId,
  uploadId,
  standalone = false,
  documentKey,
  dirty,
  locked,
  savedRevision,
  savedDocumentKey,
  beforeRun,
  onConflict,
  onLocate,
  onApplied,
}: ResumeCheckProps) => {
  const client = useQueryClient();
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [consent, setConsent] = useState<{
    value: AnalysisConsent;
    key: string;
  } | null>(null);
  const [selectedHistory, setSelectedHistory] = useState("");
  const options = uploadId
    ? uploadedReportQuery(uploadId)
    : resumeReportQuery(resumeId, "pdf");
  const query = useQuery(options);
  const active = query.data?.latestRun;
  const running = active?.status === "running";
  const busy = starting || running;
  const result =
    query.data?.history.find((report) => report.id === selectedHistory) ??
    query.data?.result ??
    query.data?.history[0];
  // Autosave can acknowledge a newer revision while this page stays mounted.
  // Eligibility must follow that saved state rather than the navigation snapshot.
  const sourceStale =
    dirty ||
    result?.draftRevision !== savedRevision ||
    savedDocumentKey !== documentKey;
  const consentChanged =
    dirty ||
    Boolean(
      consent &&
      (consent.key !== documentKey ||
        consent.value.expectedRevision !== savedRevision),
    );
  const configurationChanged = Boolean(
    result?.ai.requested &&
    query.data?.aiConfiguration &&
    (result.ai.model !== query.data.aiConfiguration.model ||
      result.ai.endpoint !== query.data.aiConfiguration.endpoint),
  );
  const stale =
    sourceStale ||
    configurationChanged ||
    result?.engineVersion !== query.data?.versions.engineVersion ||
    result?.parserVersion !== query.data?.versions.parserVersion ||
    result?.rendererVersion !== query.data?.versions.rendererVersion;

  const start = async (revision: number, ai: boolean) => {
    const report = await (uploadId ? requestUploadCheck : requestResume)(
      uploadId ? `/${uploadId}/analysis` : `/${resumeId}/analysis/pdf`,
      reportSchema,
      {
        method: "POST",
        body: {
          expectedRevision: revision,
          includeAi: ai,
          ...(ai && consent
            ? { consentFingerprint: consent.value.fingerprint }
            : {}),
        },
      },
    );
    await client.cancelQueries({ queryKey: options.queryKey });
    client.setQueryData<ReportEnvelope>(options.queryKey, (previous) => ({
      result: previous?.result ?? null,
      versions: previous?.versions ?? {
        engineVersion: report.engineVersion,
        parserVersion: report.parserVersion,
        rendererVersion: report.rendererVersion,
      },
      latestRun: report,
      legacyResult: previous?.legacyResult ?? null,
      history: previous?.history ?? [],
      legacyAvailable: previous?.legacyAvailable ?? false,
      aiAvailable: previous?.aiAvailable ?? false,
      aiConfiguration: previous?.aiConfiguration,
    }));
    setSelectedHistory("");
    setConsent(null);
    void client.invalidateQueries({ queryKey: options.queryKey });
  };
  const perform = async (mode: "full" | "without-ai" | "confirm" = "full") => {
    if (startingRef.current || running) return;
    startingRef.current = true;
    setStarting(true);
    setError("");
    setNotice("");
    try {
      if (mode === "confirm") {
        if (!consent || consentChanged) return;
        await start(consent.value.expectedRevision, true);
      } else {
        const revision = await beforeRun();
        if (revision === null) return;
        if (mode === "full") {
          const value = await (uploadId ? requestUploadCheck : requestResume)(
            uploadId ? `/${uploadId}/consent` : `/${resumeId}/analysis-consent`,
            analysisConsentSchema,
            { method: "POST", body: { expectedRevision: revision } },
          );
          if (value.available && value.excerpts.length) {
            setConsent({ value, key: documentKey });
          } else {
            await start(revision, false);
            setNotice(
              value.available
                ? "No eligible writing was found. This report includes the supported non-AI checks."
                : "AI review is unavailable right now. This report includes the supported non-AI checks.",
            );
          }
        } else await start(revision, false);
      }
    } catch (cause) {
      setConsent(null);
      if (cause instanceof ResumeRequestError && cause.status === 409)
        onConflict();
      setError(
        "Couldn’t start this check. Refresh its status or try again; the previous complete report is preserved.",
      );
      void client.invalidateQueries({ queryKey: options.queryKey });
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  };
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      {!standalone && (
        <div className="flex flex-col gap-2">
          <h2 className="text-2xl font-semibold tracking-tight">
            Resume Check
          </h2>
          <p className="max-w-2xl text-sm leading-relaxed text-muted">
            Check your resume for common ATS issues and get clear steps to
            improve it.
          </p>
        </div>
      )}
      <div className="flex flex-col gap-3 rounded-xl border border-line p-4">
        <p className="text-sm text-muted">
          {uploadId
            ? "Check the extracted writing from your original file. Unsupported layout and source comparisons are excluded from the score."
            : "Check your resume’s readability, structure, and writing. Your CV stays unchanged."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-resume-check-start
            disabled={Boolean(busy || consent)}
            onClick={() => void perform()}
            className="pressable-action min-h-11 rounded-lg bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-hover active:bg-accent-hover disabled:opacity-50"
          >
            {starting
              ? "Preparing check…"
              : running
                ? "Check in progress"
                : "Run Resume Check"}
          </button>
          <button
            type="button"
            disabled={Boolean(busy || consent)}
            onClick={() => void perform("without-ai")}
            className="pressable-action min-h-11 rounded-lg px-3 text-sm font-medium text-muted hover:bg-canvas active:bg-accent-soft disabled:opacity-50"
          >
            Check without AI
          </button>
        </div>
        <p className="text-xs text-muted">
          You’ll confirm before any CV text is sent for AI review.
        </p>
      </div>
      {notice && (
        <p
          role="status"
          className="rounded-lg bg-canvas p-3 text-sm text-muted"
        >
          {notice}
        </p>
      )}
      {(error || query.isError) && (
        <div
          role="alert"
          className="rounded-lg border border-danger/25 bg-danger-soft p-3 text-sm text-danger"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span>
              {error ||
                "Couldn’t refresh this report. Your previous results are still available."}
            </span>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="min-h-10 rounded-md px-2 font-semibold underline active:bg-accent-soft"
            >
              Refresh status
            </button>
          </div>
        </div>
      )}
      {query.isPending && (
        <p role="status" className="text-sm text-muted">
          Loading saved reports…
        </p>
      )}
      {active && (running || active.status === "complete") && (
        <ResumeCheckProgress
          key={`progress:${active.id}`}
          report={active}
          hasPreviousReport={Boolean(result)}
        />
      )}
      {active && ["failed", "incomplete"].includes(active.status) && (
        <InlineAlert>{active.message}</InlineAlert>
      )}
      {!result && query.isSuccess && !running && (
        <div className="flex flex-col gap-2 rounded-2xl border border-dashed border-line bg-canvas p-6">
          <h3 className="font-semibold">
            See the evidence behind your next edit
          </h3>
          <p className="text-sm text-muted">
            Run your first detailed report to see category scores, findings and
            specific next steps.
          </p>
        </div>
      )}
      {Boolean(query.data?.history.length) && (
        <label className="flex flex-col gap-2 text-xs font-semibold">
          {uploadId ? "Reports for this upload" : "Saved reports"}
          <DropdownSelect
            ariaLabel={uploadId ? "Reports for this upload" : "Saved reports"}
            value={selectedHistory || query.data?.result?.id || ""}
            onValueChange={setSelectedHistory}
            options={(query.data?.history ?? []).map((report) => ({
              value: report.id,
              label: `${uploadId ? "Checked" : `Revision ${report.draftRevision}`} · ${formatReportDateTime(report.createdAt)}${report.status === "incomplete" ? " · incomplete" : ""}`,
            }))}
          />
        </label>
      )}
      {result && (
        <ResumeReportView
          key={`report:${result.id}`}
          report={result}
          uploaded={Boolean(uploadId)}
          resumeId={resumeId}
          dirty={dirty}
          locked={locked}
          beforeRun={beforeRun}
          onApplied={onApplied}
          stale={stale}
          savedRevision={savedRevision}
          onLocate={onLocate}
        />
      )}
      <ResumeAnalysisConsent
        uploaded={Boolean(uploadId)}
        consent={consent?.value ?? null}
        changed={consentChanged}
        busy={busy}
        onClose={() => setConsent(null)}
        onConfirm={() => void perform("confirm")}
      />
    </div>
  );
};
export { ResumeCheck };
