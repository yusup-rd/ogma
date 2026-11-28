"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  analysisConsentSchema,
  reportSchema,
  stages,
  stageLabels,
  type AnalysisConsent,
  type EvidenceAnchor,
  type ReportEnvelope,
} from "@ogma/contracts/resume-report";
import { requestResume, ResumeRequestError } from "@/lib/resumes/resume-api";
import { resumeReportQuery } from "@/lib/queries/resume-report-queries";
import { formatDateTime } from "@/lib/formatUtil";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ResumeReportView } from "./resume-report";
import { ResumeAnalysisConsent } from "./resume-analysis-consent";

interface ResumeCheckProps {
  resumeId: string;
  documentKey: string;
  dirty: boolean;
  initialRevision: number;
  initialDocumentKey: string;
  beforeRun: () => Promise<number | null>;
  onConflict: () => void;
  onLocate: (anchor: EvidenceAnchor) => void;
}

const ResumeCheck = ({
  resumeId,
  documentKey,
  dirty,
  initialRevision,
  initialDocumentKey,
  beforeRun,
  onConflict,
  onLocate,
}: ResumeCheckProps) => {
  const client = useQueryClient();
  const [format, setFormat] = useState<"pdf" | "docx">("pdf");
  const [includeAi, setIncludeAi] = useState(false);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [error, setError] = useState("");
  const [consent, setConsent] = useState<{
    value: AnalysisConsent;
    key: string;
  } | null>(null);
  const [selectedHistory, setSelectedHistory] = useState("");
  const [checkedKeys, setCheckedKeys] = useState(
    () => new Map<string, string>(),
  );
  const options = resumeReportQuery(resumeId, format);
  const query = useQuery(options);
  const active = query.data?.latestRun;
  const running = active?.status === "running";
  const busy = starting || running;
  const result =
    query.data?.history.find((report) => report.id === selectedHistory) ??
    query.data?.result;
  const resultKey = result
    ? (checkedKeys.get(result.id) ??
      (result.draftRevision === initialRevision
        ? initialDocumentKey
        : undefined))
    : undefined;
  const stale =
    dirty ||
    resultKey !== documentKey ||
    result?.engineVersion !== query.data?.versions.engineVersion ||
    result?.parserVersion !== query.data?.versions.parserVersion ||
    result?.rendererVersion !== query.data?.versions.rendererVersion;

  const start = async (revision: number, key: string, ai: boolean) => {
    const report = await requestResume(
      `/${resumeId}/analysis/${format}`,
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
    setCheckedKeys((previous) => new Map(previous).set(report.id, key));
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
    }));
    setSelectedHistory("");
    setConsent(null);
    void client.invalidateQueries({ queryKey: options.queryKey });
  };
  const perform = async (confirm = false) => {
    if (startingRef.current || running) return;
    startingRef.current = true;
    setStarting(true);
    setError("");
    try {
      if (confirm && consent) {
        if (dirty || consent.key !== documentKey) return;
        await start(consent.value.expectedRevision, consent.key, true);
      } else {
        const revision = await beforeRun();
        if (revision === null) return;
        if (includeAi) {
          const value = await requestResume(
            `/${resumeId}/analysis-consent`,
            analysisConsentSchema,
            { method: "POST", body: { expectedRevision: revision } },
          );
          setConsent({ value, key: documentKey });
        } else await start(revision, documentKey, false);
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
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold tracking-tight">Resume Check</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          Understand what survives your export, where your experience needs more
          detail, and what to improve next. Check the format you plan to send.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line p-4">
        <label className="flex min-w-40 flex-1 flex-col gap-2 text-xs font-semibold">
          Export format
          <DropdownSelect
            ariaLabel="Export format"
            disabled={Boolean(busy || consent)}
            value={format}
            onValueChange={(value) => {
              setError("");
              setSelectedHistory("");
              setFormat(value === "docx" ? "docx" : "pdf");
            }}
            triggerClassName="min-h-11"
            options={[
              { value: "pdf", label: "PDF" },
              { value: "docx", label: "Word DOCX" },
            ]}
          />
        </label>
        <button
          type="button"
          data-resume-check-start
          disabled={Boolean(busy || consent)}
          onClick={() => void perform()}
          className="min-h-11 rounded-lg bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-hover active:bg-accent-hover disabled:opacity-50"
        >
          {starting
            ? "Preparing check…"
            : running
              ? "Check in progress"
              : includeAi
                ? "Review excerpts and run"
                : "Run Resume Check"}
        </button>
        <label className="flex min-h-11 w-full items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includeAi}
            disabled={Boolean(busy || consent) || !query.data?.aiAvailable}
            onChange={(event) => setIncludeAi(event.target.checked)}
            className="size-4"
          />
          Include optional language analysis{" "}
          {query.data && !query.data.aiAvailable && (
            <span className="text-xs text-muted">· provider unavailable</span>
          )}
        </label>
        <p className="text-xs text-muted">
          Language analysis sends only the excerpts you review. Parsing and
          structure checks work without it. No CV edits are applied by this
          check.
        </p>
      </div>
      {(error || query.isError) && (
        <InlineAlert>
          <div className="flex flex-wrap items-center gap-3">
            <span>
              {error || "Report refresh failed. Cached results remain visible."}
            </span>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="min-h-10 rounded-md px-2 font-semibold underline active:bg-accent-soft"
            >
              Refresh status
            </button>
          </div>
        </InlineAlert>
      )}
      {query.isPending && (
        <p role="status" className="text-sm text-muted">
          Loading saved reports…
        </p>
      )}
      {running && (
        <div
          data-resume-check-progress
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className="flex flex-col gap-3 rounded-xl border border-accent/25 bg-accent-soft p-4"
        >
          <p className="text-sm font-semibold text-accent">
            {stageLabels[active.stage]}
          </p>
          <ol className="flex flex-wrap gap-2 text-xs text-muted">
            {stages.map((stage, index) => (
              <li
                key={stage}
                aria-current={active.stage === stage ? "step" : undefined}
                className="rounded-md bg-paper px-2 py-1 aria-current:font-semibold aria-current:text-accent"
              >
                {index < stages.indexOf(active.stage) ? "✓ " : ""}
                {stageLabels[stage]}
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted">
            {active.message} You can leave this screen and return to check
            progress. Your previous report stays below.
          </p>
        </div>
      )}
      {active && ["failed", "incomplete"].includes(active.status) && (
        <InlineAlert>{active.message}</InlineAlert>
      )}
      {!result && !query.isPending && !running && (
        <div className="flex flex-col gap-2 rounded-2xl border border-dashed border-line bg-canvas p-6">
          <h3 className="font-semibold">
            See the evidence behind your next edit
          </h3>
          <p className="text-sm text-muted">
            Run your first detailed report to see category scores, findings and
            specific next steps.
            {query.data?.legacyAvailable
              ? " Your earlier basic reports remain stored; run again to use the new rubric."
              : ""}
          </p>
        </div>
      )}
      {Boolean(query.data?.history.length) && (
        <label className="flex flex-col gap-2 text-xs font-semibold">
          Saved reports
          <DropdownSelect
            ariaLabel="Saved reports"
            value={selectedHistory || query.data?.result?.id || ""}
            onValueChange={setSelectedHistory}
            options={(query.data?.history ?? []).map((report) => ({
              value: report.id,
              label: `Revision ${report.draftRevision} · ${formatDateTime(report.createdAt, "UTC")} UTC${report.status === "incomplete" ? " · incomplete" : ""}`,
            }))}
          />
        </label>
      )}
      {query.data?.legacyResult && (
        <details className="rounded-xl border border-line p-4">
          <summary className="text-sm font-semibold">
            Previous basic report · rubric 1 ·{" "}
            {query.data.legacyResult.score ?? "incomplete"}/100
          </summary>
          <div className="flex flex-col gap-3 pt-3">
            <p className="text-xs text-muted">
              Stored for reference. Its binary score is not comparable with the
              new graded rubric.
            </p>
            {query.data.legacyResult.checks.map((check) => (
              <div
                key={check.id}
                className="flex flex-col gap-1 rounded-lg bg-canvas p-3"
              >
                <p className="text-sm font-medium">
                  {check.label} · {check.status}
                </p>
                <p className="text-xs text-muted">{check.fix}</p>
              </div>
            ))}
          </div>
        </details>
      )}
      {result && (
        <ResumeReportView
          key={result.id}
          report={result}
          stale={stale}
          onLocate={onLocate}
        />
      )}
      <ResumeAnalysisConsent
        consent={consent?.value ?? null}
        changed={dirty || Boolean(consent && consent.key !== documentKey)}
        busy={starting}
        onClose={() => setConsent(null)}
        onConfirm={() => void perform(true)}
      />
    </div>
  );
};
export { ResumeCheck };
