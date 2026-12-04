import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import {
  analysisConsentSchema,
  criteria,
  reportEnvelopeSchema,
  reportSchema,
  scoreReport,
  type ResumeReport,
  type AnalysisExcerpt,
} from "@ogma/contracts/resume-report";
import {
  uploadCheckReviewSchema,
  type UploadCheckReview,
} from "@ogma/contracts/resume-upload-check";
import type { DraftContent } from "../../../../packages/contracts/resume-content";
import { ImportExtractionService } from "../imports/import-extraction.service";
import { proposeImportedResume } from "../imports/propose-imported-resume";
import { reportExcerpts } from "./ai/resume-ai-excerpts";
import { ResumeAnalysisAiService } from "./ai/resume-analysis-ai.service";
import { ResumeAnalysisService } from "./resume-analysis.service";
import { diagnostic, structureDiagnostics } from "./resume-report-rules";
import { reportVersions } from "./resume-report-versions";

interface UploadSession {
  ownerId: string;
  review: UploadCheckReview;
  fingerprint: string;
  content: DraftContent;
  excerpts: AnalysisExcerpt[];
  extracted: Awaited<ReturnType<ImportExtractionService["extract"]>>;
  reports: ResumeReport[];
}
const hash = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const lifetime = 60 * 60_000;

// Uploaded documents are temporary checks, never implicit Resume/Library writes.
// Retain extracted data only; the original bytes are released after parsing.
@Injectable()
export class UploadedResumeCheckService implements OnModuleDestroy {
  private readonly sessions = new Map<string, UploadSession>();
  private readonly cleanup = setInterval(() => {
    for (const [id, session] of this.sessions)
      if (Date.parse(session.review.expiresAt) <= Date.now())
        this.sessions.delete(id);
  }, 60_000).unref();

  constructor(
    private readonly extraction: ImportExtractionService,
    private readonly analysis: ResumeAnalysisService,
    private readonly ai: ResumeAnalysisAiService,
  ) {}

  onModuleDestroy() {
    clearInterval(this.cleanup);
    this.sessions.clear();
  }

  async upload(
    ownerId: string,
    input: { name: string; format: "pdf" | "docx"; base64: string },
  ) {
    const extracted = await this.extraction.extract(input);
    const proposal = proposeImportedResume(extracted.text, extracted.links);
    const content = proposal.document.content;
    const excerpts = reportExcerpts(content);
    // Unknown sections receive clarity review only. Never infer a job role or
    // apply ownership/accomplishment criteria to uncertain imported content.
    if (proposal.unmapped.trim()) {
      excerpts.push(
        ...reportExcerpts({
          ...content,
          summary: proposal.unmapped,
          experience: [],
          projects: [],
          education: [],
          volunteering: [],
          publications: [],
        }).map((excerpt) => ({
          ...excerpt,
          label: "Unclassified extracted text",
          entryLabel: "Unclassified extracted text",
          contextId: "upload:unclassified",
        })),
      );
    }
    const review = uploadCheckReviewSchema.parse({
      id: randomUUID(),
      name: input.name,
      format: input.format,
      text: extracted.text,
      pageCount: extracted.pageCount,
      warnings: [
        ...extracted.warnings,
        "Original-file text is checked directly. Text preservation, reading order, clipping and font size cannot be verified against an Ogma source document and are not scored.",
        "Detected sections may be incomplete. Contact, section, entry and date checks are not scored from automatic import guesses.",
        ...(proposal.unmapped.trim()
          ? [
              "Some text could not be assigned to a section. AI can review its clarity, but will not rate its supporting detail or contribution.",
            ]
          : []),
      ],
      expiresAt: new Date(Date.now() + lifetime).toISOString(),
    });
    // Bound private memory even when many files are uploaded. An active check
    // keeps its session until expiry; completed older uploads can be replaced.
    const owned = [...this.sessions.values()].filter(
      (session) => session.ownerId === ownerId,
    );
    if (owned.length >= 5) {
      const oldest = owned.find(
        (session) =>
          !session.reports.some((report) => report.status === "running"),
      );
      if (!oldest)
        throw new BadRequestException("Wait for your current check to finish.");
      this.sessions.delete(oldest.review.id);
    }
    this.sessions.set(review.id, {
      ownerId,
      review,
      content,
      extracted,
      fingerprint: hash(Buffer.from(input.base64, "base64")),
      excerpts: excerpts.map((excerpt, index) => ({
        ...excerpt,
        id: `excerpt-${index + 1}`,
      })),
      reports: [],
    });
    return review;
  }

  private session(ownerId: string, id: string) {
    const session = this.sessions.get(id);
    if (
      !session ||
      session.ownerId !== ownerId ||
      Date.parse(session.review.expiresAt) <= Date.now()
    )
      throw new NotFoundException(
        "This uploaded check expired. Upload the file again.",
      );
    return session;
  }

  review(ownerId: string, id: string) {
    return this.session(ownerId, id).review;
  }

  consent(ownerId: string, id: string) {
    const session = this.session(ownerId, id);
    const selection = {
      expectedRevision: 1,
      excerpts: session.excerpts,
      ...this.ai.configuration(),
    };
    return analysisConsentSchema.parse({
      ...selection,
      fingerprint: hash(
        JSON.stringify({
          uploadId: id,
          file: session.fingerprint,
          ...selection,
        }),
      ),
    });
  }

  latest(ownerId: string, id: string) {
    const session = this.session(ownerId, id);
    return reportEnvelopeSchema.parse({
      versions: reportVersions,
      aiConfiguration: {
        model: this.ai.configuration().model ?? null,
        endpoint: this.ai.configuration().endpoint ?? null,
      },
      aiAvailable: this.ai.configuration().available,
      result:
        session.reports.find((report) => report.status === "complete") ?? null,
      latestRun: session.reports[0] ?? null,
      history: session.reports.filter((report) =>
        ["complete", "incomplete"].includes(report.status),
      ),
      legacyResult: null,
      legacyAvailable: false,
    });
  }

  run(ownerId: string, id: string, includeAi: boolean, fingerprint?: string) {
    const session = this.session(ownerId, id);
    if (includeAi && fingerprint !== this.consent(ownerId, id).fingerprint)
      throw new BadRequestException(
        "Review the current text before sending it for AI analysis.",
      );
    const checks = criteria
      .filter(
        (rule) =>
          rule.category === "export" ||
          [
            "identity",
            "sections",
            "entry-context",
            "dates",
            "social-links",
          ].includes(rule.id),
      )
      .map((rule) =>
        diagnostic(
          rule.id,
          rule.id === "text-coverage" && !session.extracted.text.trim()
            ? 0
            : null,
          rule.id === "text-coverage"
            ? session.extracted.text.trim()
              ? "Selectable text was extracted from the original file. Complete preservation cannot be proved without an independent source."
              : "No selectable text could be extracted from the original file."
            : "This measurement requires a verified source document or renderer geometry. Automatic import guesses are not scored.",
          "Review the original file alongside the extracted text. Use a text-based PDF or DOCX and confirm its content and layout manually.",
        ),
      );
    // Exact repetition can be measured in detected passages without treating
    // guessed fields as verified. Other structure checks remain unassessed.
    checks.push(
      ...structureDiagnostics(session.content).filter(
        (check) => check.id === "repetition",
      ),
    );
    const report = reportSchema.parse({
      id: randomUUID(),
      draftRevision: 1,
      fingerprint: session.fingerprint,
      format: session.review.format,
      rubricVersion: 2,
      ...reportVersions,
      artifactFingerprint: session.fingerprint,
      createdAt: new Date().toISOString(),
      completedAt: null,
      status: "running",
      stage: "content",
      message: "Reviewing the original uploaded file.",
      checks,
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
    });
    const persist = async (value: ResumeReport) => {
      const position = session.reports.findIndex(
        (previous) => previous.id === value.id,
      );
      if (
        position < 0 ||
        !this.sessions.has(id) ||
        session.reports[position].status !== "running"
      )
        return { count: 0 };
      session.reports[position] = reportSchema.parse(value);
      return { count: 1 };
    };
    // startUploaded acquires the shared owner-wide run slot before any AI call.
    // Insert first so progress persistence can find the run, then roll back on rejection.
    session.reports.unshift(reportSchema.parse(report));
    try {
      const started = this.analysis.startUploaded(
        ownerId,
        report,
        session.content,
        session.extracted,
        persist,
        session.excerpts,
      );
      session.reports.splice(20);
      return started;
    } catch (error) {
      session.reports = session.reports.filter(
        (previous) => previous.id !== report.id,
      );
      throw error;
    }
  }
}
