import type { z } from "zod";
import type { AnalysisResult } from "./resume-analysis.cjs";
export type ReportCategory = "export" | "structure" | "evidence" | "writing";
export type ReportStage =
  "preparing" | "parsing" | "content" | "skills" | "recommendations";
export interface EvidenceAnchor {
  section: string;
  entryId?: string;
  field: string;
  excerpt: string;
  page?: number;
}
export interface AnalysisExcerpt extends EvidenceAnchor {
  id: string;
  label?: string;
  partialStart?: boolean;
  partialEnd?: boolean;
  context?: string;
  contextId?: string;
  entryLabel?: string;
  unitLabel?: string;
}
export interface ReportDiagnostic {
  id: string;
  category: ReportCategory;
  label: string;
  state: "good" | "needs-attention" | "advisory" | "not-assessed";
  rating: number | null;
  weight: number;
  severity: "error" | "warning" | "info";
  confidence: number;
  reason: string;
  action: string;
  evidence: EvidenceAnchor[];
  source: "measured" | "ai" | "advisory";
  reviewIssue?: AiIssue["code"];
  reviewerNote?: string;
  entryLabel?: string;
  unitLabel?: string;
  reviewUnitId?: string;
}
export interface CategoryScore {
  id: ReportCategory;
  label: string;
  weight: number;
  score: number | null;
  assessed: number;
  total: number;
}
export interface ResumeReport {
  id: string;
  draftRevision: number;
  fingerprint: string;
  format: "pdf" | "docx";
  rubricVersion: 2;
  engineVersion: string;
  parserVersion: string;
  rendererVersion: string;
  artifactFingerprint: string | null;
  createdAt: string;
  completedAt: string | null;
  status: "running" | "complete" | "incomplete" | "failed";
  stage: ReportStage;
  message: string;
  score: number | null;
  checks: ReportDiagnostic[];
  categories: CategoryScore[];
  skills: string[];
  ai: {
    requested: boolean;
    model: string | null;
    endpoint?: string | null;
    status:
      "not-requested" | "pending" | "complete" | "partial" | "unavailable";
    message: string;
    issues?: AiIssue[];
    requests?: number;
    plannedRequests?: number;
    progress?: AiTextProgress;
    batches?: AiBatchResult[];
  };
}
export interface AiIssue {
  code:
    | "configuration"
    | "authentication"
    | "rate-limit"
    | "quota"
    | "provider-error"
    | "network"
    | "timeout"
    | "request-rejected"
    | "invalid-response"
    | "output-limit"
    | "input-limit"
    | "refused"
    | "unsupported-evidence"
    | "missing-findings"
    | "quote-mismatch"
    | "duplicate-findings"
    | "inconsistent-rating"
    | "incomplete-quote"
    | "low-confidence"
    | "insufficient-evidence"
    | "unknown"
    | "internal-error";
  status?: number;
  retryAfterSeconds?: number;
}
export interface AiTextProgress {
  totalParts: number;
  completedParts: number;
  firstPart: number | null;
  lastPart: number | null;
  phase: "waiting" | "reviewing" | "recovering";
}
export interface AiBatchResult {
  number: number;
  firstPart: number;
  lastPart: number;
  assessed: number;
  total: number;
  issues: AiIssue[];
}
export const aiIssueSchema: z.ZodType<AiIssue>;
export function aiIssueMessage(issue: AiIssue): string;
export interface ReportEnvelope {
  versions: {
    engineVersion: string;
    parserVersion: string;
    rendererVersion: string;
  };
  legacyResult: AnalysisResult | null;
  result: ResumeReport | null;
  latestRun: ResumeReport | null;
  history: ResumeReport[];
  legacyAvailable: boolean;
  aiAvailable: boolean;
  aiConfiguration?: { model: string | null; endpoint: string | null };
}
export interface AnalysisConsent {
  fingerprint: string;
  expectedRevision: number;
  excerpts: AnalysisExcerpt[];
  provider: string;
  model: string | null;
  available: boolean;
}
export const rubricVersion: 2;
export const engineVersion: string;
export const criteria: {
  id: string;
  category: ReportCategory;
  label: string;
  weight: number;
}[];
export const categories: {
  id: ReportCategory;
  label: string;
  weight: number;
}[];
export const ratingAnchors: string[];
export const stages: ReportStage[];
export const stageLabels: Record<ReportStage, string>;
export const diagnosticSchema: z.ZodType<ReportDiagnostic>;
export const reportSchema: z.ZodType<ResumeReport>;
export const reportEnvelopeSchema: z.ZodType<ReportEnvelope>;
export const analysisConsentSchema: z.ZodType<AnalysisConsent>;
export function scoreReport(checks: ReportDiagnostic[]): {
  score: number | null;
  categories: CategoryScore[];
};

export function diagnosticState(
  rating: number | null,
): ReportDiagnostic["state"];
