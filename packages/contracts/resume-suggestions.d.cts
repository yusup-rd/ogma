import type { z } from "zod";
export interface OpeningVerbDraft {
  id: string | null;
  expectedRevision: number;
  changes: { before: string; after: string }[];
}
export const openingVerbDraftSchema: z.ZodType<OpeningVerbDraft>;
export interface RewritePreview {
  expectedRevision: number;
  fingerprint: string;
  before: string;
  context: string;
  otherOpeningVerbs?: string[];
  label: string;
}
export interface RewriteSuggestion {
  outcome?: "suggested" | "needs-detail" | "needs-review";
  reviewNote?: string | null;
  id: string | null;
  before: string;
  replacement: string | null;
  question: string | null;
  example?: string | null;
  explanation?: string | null;
  expectedRevision: number;
}
export type SuggestionSource =
  RewritePreview | { status: "changed"; currentText: string | null };
export const suggestionSourceSchema: z.ZodType<SuggestionSource>;
export const rewritePreviewSchema: z.ZodType<RewritePreview>;
export const rewriteSuggestionSchema: z.ZodType<RewriteSuggestion>;
