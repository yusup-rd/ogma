import type { DraftContent } from "../../../../packages/contracts/resume-content";
import type { ExtractedArtifact } from "./resume-report-rules";
import { reportExcerpts } from "./ai/resume-ai-excerpts";
import { aiFailure } from "./ai/resume-ai-errors";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { analysisResultSchema } from "@ogma/contracts/resume-analysis";
import {
  analysisConsentSchema,
  reportEnvelopeSchema,
  reportSchema,
  scoreReport,
  aiIssueMessage,
  type ReportStage,
  type AnalysisExcerpt,
  type ResumeReport,
  type ReportEnvelope,
} from "@ogma/contracts/resume-report";
import { DatabaseService } from "../database/database.service";
import { DocumentPrototypeService } from "../document-prototype/document-prototype.service";
import { ImportExtractionService } from "../imports/import-extraction.service";
import { paginateResume } from "../resume-layouts/paginate-resume";
import { renderResumeLayout } from "../resume-layouts/render-resume-layout";
import { renderResumeWord } from "../resume-layouts/render-resume-word";
import { ResumesService } from "./resumes.service";
import {
  ResumeAnalysisAiService,
  unavailableSemanticChecks,
} from "./ai/resume-analysis-ai.service";
import { reportContentForDraft } from "./resume-report-content";
import { reportVersions } from "./resume-report-versions";
import { wordReportInputs } from "./resume-word-report-inputs";
import {
  exportDiagnostics,
  repeatedOpeningTips,
  structureDiagnostics,
} from "./resume-report-rules";

const hash = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");

@Injectable()
export class ResumeAnalysisService implements OnModuleInit {
  private readonly ownersRunning = new Map<
    string,
    { id: string; controller: AbortController }
  >();
  constructor(
    private readonly resumes: ResumesService,
    private readonly documents: DocumentPrototypeService,
    private readonly extraction: ImportExtractionService,
    private readonly database: DatabaseService,
    private readonly ai: ResumeAnalysisAiService,
  ) {}
  async onModuleInit() {
    // The private release runs one API worker. Restarted jobs cannot finish in memory.
    const rows = await this.database.analysisRun
      .findMany({
        where: {
          rubricVersion: 2,
          result: { path: ["status"], equals: "running" },
        },
      })
      .catch(() => []);
    for (const row of rows) {
      const parsed = reportSchema.safeParse(row.result);
      if (parsed.success)
        await this.persist({
          ...parsed.data,
          status: "failed",
          completedAt: new Date().toISOString(),
          message:
            "The API restarted during this check. Run again; the previous complete report is preserved.",
        }).catch(() => undefined);
    }
  }
  private persist(report: ResumeReport) {
    const validated = reportSchema.parse(report);
    return this.database.analysisRun.updateMany({
      where: { id: report.id, result: { path: ["status"], equals: "running" } },
      data: { result: JSON.parse(JSON.stringify(validated)) },
    });
  }
  async latest(
    ownerId: string,
    resumeId: string,
    format: "pdf" | "docx",
  ): Promise<ReportEnvelope> {
    await this.resumes.get(ownerId, resumeId);
    const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }];
    const [rows, completeRow, legacyRow] = await Promise.all([
      this.database.analysisRun.findMany({
        where: { resumeId, format, rubricVersion: 2 },
        orderBy,
        take: 100,
      }),
      this.database.analysisRun.findFirst({
        where: {
          resumeId,
          format,
          rubricVersion: 2,
          result: { path: ["status"], equals: "complete" },
        },
        orderBy,
      }),
      this.database.analysisRun.findFirst({
        where: { resumeId, format, rubricVersion: 1 },
        orderBy,
      }),
    ]);
    const reports = rows.flatMap((row) => {
      const parsed = reportSchema.safeParse(row.result);
      return parsed.success ? [parsed.data] : [];
    });
    const complete = reportSchema.safeParse(completeRow?.result);
    if (complete.success) {
      const position = reports.findIndex(
        (report) => report.id === complete.data.id,
      );
      if (position >= 0) reports[position] = complete.data;
      else reports.push(complete.data);
    }
    reports.sort(
      (left, right) =>
        right.createdAt.localeCompare(left.createdAt) ||
        right.id.localeCompare(left.id),
    );
    const latestRun = reports[0] ?? null;
    const active = [...this.ownersRunning.values()].find(
      (run) => run.id === latestRun?.id,
    );
    if (
      latestRun?.status === "running" &&
      (!active || Date.now() - Date.parse(latestRun.createdAt) > 600_000)
    ) {
      active?.controller.abort();
      if (active) this.ownersRunning.delete(ownerId);
      latestRun.status = "failed";
      latestRun.completedAt = new Date().toISOString();
      latestRun.message =
        "This check did not finish. Run it again; your previous report is preserved.";
      await this.persist(latestRun);
      return this.latest(ownerId, resumeId, format);
    }
    const previous =
      reports.find((report) => report.status === "complete") ?? null;
    if (previous && !reports.some((report) => report.id === previous.id))
      reports.push(previous);
    const legacy = analysisResultSchema.safeParse(legacyRow?.result);
    const history = reports
      .filter(
        (report) =>
          report.status === "complete" || report.status === "incomplete",
      )
      .slice(0, 20);
    if (previous && !history.some((report) => report.id === previous.id)) {
      history.splice(19);
      history.push(previous);
    }
    return reportEnvelopeSchema.parse({
      versions: reportVersions,
      aiConfiguration: {
        model: this.ai.configuration().model ?? null,
        endpoint: this.ai.configuration().endpoint ?? null,
      },
      legacyResult: legacy.success ? legacy.data : null,
      result: previous,
      latestRun,
      history,
      legacyAvailable: legacy.success,
      aiAvailable: this.ai.configuration().available,
    });
  }
  async getRun(ownerId: string, resumeId: string, runId: string) {
    await this.resumes.get(ownerId, resumeId);
    const row = await this.database.analysisRun.findFirst({
      where: { id: runId, resumeId },
    });
    if (!row) throw new NotFoundException("Report not found.");
    const report = reportSchema.parse(row.result);
    if (report.status === "running") {
      const active = this.ownersRunning.get(ownerId);
      if (
        active?.id !== runId ||
        Date.now() - Date.parse(report.createdAt) > 600_000
      ) {
        if (active?.id === runId) {
          active.controller.abort();
          this.ownersRunning.delete(ownerId);
        }
        await this.persist({
          ...report,
          status: "failed",
          completedAt: new Date().toISOString(),
          message: "This check did not finish. Run it again.",
        });
        const refreshed = await this.database.analysisRun.findFirst({
          where: { id: runId, resumeId },
        });
        if (refreshed) return reportSchema.parse(refreshed.result);
      }
    }
    return report;
  }
  async consent(ownerId: string, resumeId: string, revision: number) {
    const { draft, layout } = await this.resumes.getRenderSnapshot(
      ownerId,
      resumeId,
      revision,
    );
    const selection = {
      expectedRevision: revision,
      excerpts: reportExcerpts(reportContentForDraft(draft, layout)),
      ...this.ai.configuration(),
    };
    return analysisConsentSchema.parse({
      ...selection,
      fingerprint: hash(JSON.stringify(selection)),
    });
  }
  async run(
    ownerId: string,
    resumeId: string,
    expectedRevision: number,
    format: "pdf" | "docx",
    includeAi = false,
    consentFingerprint?: string,
  ) {
    if (this.ownersRunning.has(ownerId))
      throw new ServiceUnavailableException(
        "A Resume Check is already running. Wait for it to finish.",
      );
    const active = { id: "", controller: new AbortController() };
    this.ownersRunning.set(ownerId, active);
    try {
      const snapshot = await this.resumes.getRenderSnapshot(
        ownerId,
        resumeId,
        expectedRevision,
      );
      if (includeAi) {
        const selection = {
          expectedRevision,
          excerpts: reportExcerpts(
            reportContentForDraft(snapshot.draft, snapshot.layout),
          ),
          ...this.ai.configuration(),
        };
        if (consentFingerprint !== hash(JSON.stringify(selection)))
          throw new BadRequestException(
            "Review the current excerpts and provider before sending language analysis.",
          );
      }
      const report: ResumeReport = {
        id: randomUUID(),
        draftRevision: snapshot.revision,
        fingerprint: hash(
          JSON.stringify({ draft: snapshot.draft, layout: snapshot.layout }),
        ),
        format,
        rubricVersion: 2,
        engineVersion: reportVersions.engineVersion,
        parserVersion: reportVersions.parserVersion,
        rendererVersion: reportVersions.rendererVersion,
        artifactFingerprint: null,
        createdAt: new Date().toISOString(),
        completedAt: null,
        status: "running",
        stage: "preparing",
        message: "",
        checks: [],
        ...scoreReport([]),
        skills: [],
        ai: {
          requested: includeAi,
          model: includeAi ? this.ai.configuration().model : null,
          endpoint: includeAi ? this.ai.configuration().endpoint : null,
          status: includeAi ? "pending" : "not-requested",
          message: "",
          issues: [],
          requests: 0,
        },
      };
      active.id = report.id;
      await this.database.analysisRun.create({
        data: {
          id: report.id,
          resumeId,
          draftRevision: expectedRevision,
          fingerprint: report.fingerprint,
          format,
          rubricVersion: 2,
          result: JSON.parse(JSON.stringify(report)),
        },
      });
      const timeout = setTimeout(() => {
        active.controller.abort();
        if (this.ownersRunning.get(ownerId) === active)
          this.ownersRunning.delete(ownerId);
        void this.persist({
          ...report,
          status: "failed",
          score: null,
          completedAt: new Date().toISOString(),
          message:
            "This check timed out. Run it again; the previous complete report is preserved.",
        }).catch(() => undefined);
      }, 8 * 60_000);
      void this.execute(report, snapshot, active.controller.signal).finally(
        () => {
          clearTimeout(timeout);
          if (this.ownersRunning.get(ownerId) === active)
            this.ownersRunning.delete(ownerId);
        },
      );
      return reportSchema.parse(report);
    } catch (error) {
      this.ownersRunning.delete(ownerId);
      throw error;
    }
  }
  private async execute(
    report: ResumeReport,
    snapshot: Awaited<ReturnType<ResumesService["getRenderSnapshot"]>>,
    signal: AbortSignal,
  ) {
    const stage = async (next: ReportStage) => {
      signal.throwIfAborted();
      report.stage = next;
      if (!(await this.persist(report)).count)
        throw new Error("Analysis is no longer running");
      signal.throwIfAborted();
    };
    try {
      signal.throwIfAborted();
      const html =
        report.format === "pdf"
          ? renderResumeLayout(snapshot.draft, snapshot.layout)
          : "";
      const inspection =
        report.format === "pdf"
          ? await this.documents.inspectResume(html, paginateResume, "check")
          : wordReportInputs(snapshot.draft, snapshot.layout);
      signal.throwIfAborted();
      const bytes =
        report.format === "pdf"
          ? await this.documents.printPdf(html, paginateResume, "check")
          : await renderResumeWord(snapshot.draft, snapshot.layout);
      report.artifactFingerprint = hash(bytes);
      await stage("parsing");
      const extracted = await this.extraction.extract(
        {
          format: report.format,
          base64: bytes.toString("base64"),
        },
        report.format === "pdf",
      );

      report.checks = exportDiagnostics(
        snapshot.draft.content,
        inspection,
        extracted,
        report.format,
      );
      await this.reviewContent(
        report,
        reportContentForDraft(snapshot.draft, snapshot.layout),
        extracted,
        signal,
        (value) => this.persist(value),
      );
    } catch {
      report.status = report.artifactFingerprint ? "incomplete" : "failed";
      report.score = null;
      report.completedAt = new Date().toISOString();
      report.message =
        "Export inspection could not finish. Retry when rendering and parsing are available. Files over 1 MB or 30 PDF pages need manual review. The previous complete report is preserved.";
      await this.persist(report).catch(() => undefined);
    }
  }

  async reviewContent(
    report: ResumeReport,
    reportContent: DraftContent,
    extracted: ExtractedArtifact,
    signal: AbortSignal,
    persist: (report: ResumeReport) => Promise<{ count: number }>,
    external = false,
    uploadedExcerpts?: AnalysisExcerpt[],
  ) {
    const stage = async (next: ReportStage) => {
      signal.throwIfAborted();
      report.stage = next;
      if (!(await persist(report)).count)
        throw new Error("Check no longer active");
      signal.throwIfAborted();
    };
    await stage("content");
    if (!external) report.checks.push(...structureDiagnostics(reportContent));
    const excerpts = uploadedExcerpts ?? reportExcerpts(reportContent);
    report.checks.push(...repeatedOpeningTips(excerpts));
    if (report.ai.requested && excerpts.length) {
      try {
        const findings = await this.ai.analyze(
          excerpts,
          async (message) => {
            report.message = message;
            await persist(report);
          },
          signal,
          async (state) => {
            report.ai.issues = state.issues;
            report.ai.requests = state.requests;
            report.ai.plannedRequests = state.plannedRequests;
            report.ai.batches = state.batches;
            report.ai.progress = state.progress;
            await persist(report);
          },
        );
        report.checks.push(...findings);
        const assessed = findings.filter(
          (check) => check.rating !== null,
        ).length;
        report.ai.status =
          assessed === findings.length
            ? "complete"
            : assessed
              ? "partial"
              : "unavailable";
        report.ai.message = `AI reviewed ${assessed} of ${findings.length} writing checks. Your CV was not changed.`;
      } catch (error) {
        signal.throwIfAborted();
        report.ai.status = "unavailable";
        report.ai.issues = [aiFailure(error)];
        report.ai.message =
          "AI writing review could not finish. Your other results are ready, and skipped checks do not affect your score. Try again later.";
        report.checks.push(
          ...unavailableSemanticChecks(
            aiIssueMessage(report.ai.issues[0]),
            excerpts,
          ),
        );
      }
    } else {
      report.ai.status = report.ai.requested ? "unavailable" : "not-requested";
      if (report.ai.requested)
        report.ai.issues = [{ code: "insufficient-evidence" }];
      report.ai.message = report.ai.requested
        ? "There was no writing available for AI to review."
        : "AI writing review was skipped. Your score is based on the other completed resume checks.";
      report.checks.push(...unavailableSemanticChecks(report.ai.message));
    }
    await stage("skills");
    report.skills = [
      ...new Set(
        reportContent.skills
          .flatMap((group) => group.skills.map((skill) => skill.name.trim()))
          .filter(Boolean),
      ),
    ].slice(0, 400);
    await stage("recommendations");
    Object.assign(report, scoreReport(report.checks));
    report.status = extracted.text.trim() ? "complete" : "incomplete";
    report.completedAt = new Date().toISOString();
    report.message = external
      ? extracted.text.trim()
        ? "Completed for the original uploaded file. Only supported checks contribute to this score."
        : "No selectable text was extracted. Scanned documents need a text-based PDF or DOCX; OCR is not supported."
      : !extracted.text.trim()
        ? "The exported document contained no selectable text. Review the text preservation findings and try another template."
        : "Completed for this saved revision and export. Category weights are provisional; job-specific fit is assessed separately.";
    await persist(report);
  }

  // Uploads and saved resumes share the same owner-wide run limit.
  startUploaded(
    ownerId: string,
    report: ResumeReport,
    content: DraftContent,
    extracted: ExtractedArtifact,
    persist: (report: ResumeReport) => Promise<{ count: number }>,
    excerpts: AnalysisExcerpt[],
  ) {
    if (this.ownersRunning.has(ownerId))
      throw new ServiceUnavailableException(
        "A Resume Check is already running. Wait for it to finish.",
      );
    const active = { id: report.id, controller: new AbortController() };
    this.ownersRunning.set(ownerId, active);
    const timeout = setTimeout(() => {
      active.controller.abort();
      if (this.ownersRunning.get(ownerId) === active)
        this.ownersRunning.delete(ownerId);
      report.status = "incomplete";
      report.score = null;
      report.completedAt = new Date().toISOString();
      report.message =
        "This check timed out. Run it again; your previous report is preserved.";
      void persist(report).catch(() => undefined);
    }, 8 * 60_000);
    void this.reviewContent(
      report,
      content,
      extracted,
      active.controller.signal,
      persist,
      true,
      excerpts,
    )
      .catch(async () => {
        report.status = "incomplete";
        report.score = null;
        report.completedAt = new Date().toISOString();
        report.message =
          "This check could not finish. Your previous report is preserved. Try again.";
        await persist(report);
      })
      .finally(() => {
        clearTimeout(timeout);
        if (this.ownersRunning.get(ownerId) === active)
          this.ownersRunning.delete(ownerId);
      });
    return reportSchema.parse(report);
  }
}
