const { z } = require("zod");
const rewritePreviewSchema = z.object({
  expectedRevision: z.int().positive(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  before: z.string().max(4000),
  context: z.string().max(6000),
  otherOpeningVerbs: z.array(z.string().regex(/^[a-z]+$/u)).optional(),
  label: z.string().max(160),
});
const suggestionSourceSchema = z.union([
  rewritePreviewSchema,
  z.object({
    status: z.literal("changed"),
    currentText: z.string().nullable(),
  }),
]);
const rewriteSuggestionSchema = z.object({
  outcome: z.enum(["suggested", "needs-detail", "needs-review"]).optional(),
  id: z.uuid().nullable(),
  reviewNote: z.string().max(400).nullable().optional(),
  before: z.string().max(4000),
  replacement: z.string().max(4000).nullable(),
  question: z.string().max(400).nullable(),
  example: z.string().max(400).nullable().optional(),
  explanation: z.string().max(600).nullable().optional(),
  expectedRevision: z.int().positive(),
});
const openingVerbDraftSchema = z.object({
  id: z.uuid().nullable(),
  expectedRevision: z.int().positive(),
  changes: z
    .array(
      z.object({ before: z.string().max(4000), after: z.string().max(4050) }),
    )
    .max(30),
});
module.exports = {
  openingVerbDraftSchema,
  rewritePreviewSchema,
  rewriteSuggestionSchema,
  suggestionSourceSchema,
};
