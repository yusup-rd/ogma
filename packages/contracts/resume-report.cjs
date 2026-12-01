const { z } = require("zod");
const { analysisResultSchema } = require("./resume-analysis.cjs");

const rubricVersion = 2;
const engineVersion = "ogma-report-3.2";
const aiIssueSchema = z.object({
  code: z.enum([
    "configuration",
    "authentication",
    "rate-limit",
    "quota",
    "provider-error",
    "network",
    "timeout",
    "request-rejected",
    "invalid-response",
    "output-limit",
    "input-limit",
    "refused",
    "unsupported-evidence",
    "missing-findings",
    "quote-mismatch",
    "duplicate-findings",
    "inconsistent-rating",
    "incomplete-quote",
    "low-confidence",
    "insufficient-evidence",
    "unknown",
    "internal-error",
  ]),
  status: z.int().min(100).max(599).optional(),
  retryAfterSeconds: z.int().min(0).max(86400).optional(),
});
function aiIssueMessage(issue) {
  const messages = {
    configuration: "AI is not configured on the server. Check the AI settings.",
    authentication:
      "The AI service rejected access. Check the server’s AI key and permissions.",
    "rate-limit":
      "The AI service’s request or token limit was reached. Try again after the limit resets.",
    quota:
      "The AI service’s usage allowance is exhausted. Check the account’s quota or billing.",
    "provider-error":
      "The AI service returned a server error. Try again later.",
    network: "The server could not connect to the AI service. Try again later.",
    timeout: "The AI service did not respond in time. Try again later.",
    "request-rejected":
      "The AI service rejected the request. Check the server’s model and API settings.",
    "invalid-response":
      "The AI service returned a response Ogma could not read. Try again.",
    "input-limit":
      "Some passages and their context are too long for one AI request. Shorten them or review them manually.",
    "output-limit":
      "The AI service stopped before its response was complete. Try again.",
    refused:
      "The AI service declined to review some text. Review that text yourself.",
    "unsupported-evidence":
      "Some AI feedback could not be verified against the approved text and was excluded.",
    "missing-findings":
      "AI left out requested writing checks. Those checks were excluded from your score.",
    "quote-mismatch":
      "AI quoted wording that does not match your resume. That feedback was excluded.",
    "duplicate-findings":
      "AI returned conflicting answers for the same writing check. Those answers were excluded.",
    "inconsistent-rating":
      "Some AI scores disagreed with their explanations. That feedback was excluded.",
    "incomplete-quote":
      "AI quoted an incomplete thought instead of a whole sentence or bullet. That feedback was excluded.",
    "low-confidence":
      "AI was not confident enough about some writing checks. Those checks were excluded.",
    "insufficient-evidence":
      "AI did not have enough supported context to assess some writing checks.",
    unknown:
      "The reason was not recorded. Run a new check to get an updated result.",
    "internal-error":
      "Ogma had a server error while reviewing the writing. Try again.",
  };
  return messages[issue.code] ?? messages.unknown;
}
const categories = [
  { id: "export", label: "Export parsing", weight: 0.4 },
  { id: "structure", label: "Sections and contact", weight: 0.2 },
  { id: "evidence", label: "Content evidence", weight: 0.25 },
  { id: "writing", label: "Writing and consistency", weight: 0.15 },
];
const criteria = [
  ["text-coverage", "export", "Text preservation", 0.3],
  ["field-coverage", "export", "Contact text preservation", 0.15],
  ["reading-order", "export", "Section heading order", 0.1],
  ["entry-reading-order", "export", "Entry and column reading order", 0.1],
  ["links", "export", "Clickable links", 0.15],
  ["page-fit", "export", "Page bounds and heading placement", 0.1],
  ["text-size", "export", "Readable text size", 0.1],
  ["identity", "structure", "Name and contact method", 0.4],
  ["sections", "structure", "Relevant sections", 0.3],
  ["entry-context", "structure", "Entry context", 0.3],
  ["supporting-detail", "evidence", "Actions and supporting detail", 0.6],
  ["ownership", "evidence", "Scope and contribution", 0.4],
  ["clarity", "writing", "Clarity and grammar", 0.4],
  ["repetition", "writing", "Distinct contributions", 0.3],
  ["dates", "writing", "Date chronology", 0.2],
  ["social-links", "writing", "Social link consistency", 0.1],
].map(([id, category, label, weight]) => ({ id, category, label, weight }));
const ratingAnchors = [
  "Material failure",
  "Severe gap",
  "Substantial gaps",
  "Meets the basic expectation",
  "Strong with a limited gap",
  "Complete and supported",
];
const anchorSchema = z.object({
  section: z.string().max(80),
  entryId: z.string().max(100).optional(),
  field: z.string().max(100),
  excerpt: z.string().max(32000),
  page: z.int().positive().optional(),
});
const excerptSchema = anchorSchema.extend({
  id: z.string().max(100),
  label: z.string().max(160).optional(),
  partialStart: z.boolean().optional(),
  partialEnd: z.boolean().optional(),
  context: z.string().max(200000).optional(),
  contextId: z.string().max(240).optional(),
  entryLabel: z.string().max(160).optional(),
  unitLabel: z.string().max(80).optional(),
});
const diagnosticSchema = z.object({
  id: z.string().max(100),
  category: z.enum(["export", "structure", "evidence", "writing"]),
  label: z.string().max(160),
  state: z.enum(["good", "needs-attention", "advisory", "not-assessed"]),
  rating: z.int().min(0).max(5).nullable(),
  weight: z.number().min(0).max(1),
  severity: z.enum(["error", "warning", "info"]),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(1200),
  action: z.string().max(1000),
  evidence: z.array(anchorSchema).max(30),
  source: z.enum(["measured", "ai", "advisory"]),
  reviewIssue: aiIssueSchema.shape.code.optional(),
  reviewerNote: z.string().max(240).optional(),
  entryLabel: z.string().max(160).optional(),
  unitLabel: z.string().max(80).optional(),
  reviewUnitId: z.string().max(100).optional(),
});
const stages = ["preparing", "parsing", "content", "skills", "recommendations"];
const stageLabels = {
  preparing: "Preparing the selected export",
  parsing: "Parsing your resume",
  content: "Analyzing experience and content",
  skills: "Extracting included skills",
  recommendations: "Preparing recommendations",
};
const reportSchema = z.object({
  id: z.uuid(),
  draftRevision: z.int().positive(),
  fingerprint: z.string(),
  format: z.enum(["pdf", "docx"]),
  rubricVersion: z.literal(2),
  engineVersion: z.string(),
  parserVersion: z.string(),
  rendererVersion: z.string(),
  artifactFingerprint: z.string().nullable(),
  createdAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  status: z.enum(["running", "complete", "incomplete", "failed"]),
  stage: z.enum(stages),
  message: z.string().max(500),
  score: z.int().min(0).max(100).nullable(),
  checks: z.array(diagnosticSchema),
  categories: z.array(
    z.object({
      id: z.enum(["export", "structure", "evidence", "writing"]),
      label: z.string(),
      weight: z.number(),
      score: z.int().min(0).max(100).nullable(),
      assessed: z.int().nonnegative(),
      total: z.int().nonnegative(),
    }),
  ),
  ai: z.object({
    requested: z.boolean(),
    model: z.string().nullable(),
    endpoint: z.string().nullable().optional(),
    status: z.enum([
      "not-requested",
      "pending",
      "complete",
      "partial",
      "unavailable",
    ]),
    message: z.string().max(500),
    issues: z.array(aiIssueSchema).max(32).optional(),
    requests: z.int().nonnegative().optional(),
    plannedRequests: z.int().nonnegative().optional(),
    progress: z
      .object({
        totalParts: z.int().nonnegative(),
        completedParts: z.int().nonnegative(),
        firstPart: z.int().positive().nullable(),
        lastPart: z.int().positive().nullable(),
        phase: z.enum(["waiting", "reviewing", "recovering"]),
      })
      .optional(),
    batches: z
      .array(
        z.object({
          number: z.int().positive(),
          firstPart: z.int().positive(),
          lastPart: z.int().positive(),
          assessed: z.int().nonnegative(),
          total: z.int().positive(),
          issues: z.array(aiIssueSchema).max(16),
        }),
      )
      .optional(),
  }),
  skills: z.array(z.string().max(300)).max(400),
});
const reportEnvelopeSchema = z.object({
  versions: z.object({
    engineVersion: z.string(),
    parserVersion: z.string(),
    rendererVersion: z.string(),
  }),
  legacyResult: analysisResultSchema.nullable(),
  result: reportSchema.nullable(),
  latestRun: reportSchema.nullable(),
  history: z.array(reportSchema).max(20),
  legacyAvailable: z.boolean(),
  aiAvailable: z.boolean(),
  aiConfiguration: z
    .object({ model: z.string().nullable(), endpoint: z.string().nullable() })
    .optional(),
});
const analysisConsentSchema = z.object({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  expectedRevision: z.int().positive(),
  excerpts: z.array(excerptSchema),
  provider: z.string(),
  model: z.string().nullable(),
  available: z.boolean(),
});
// Five earns full credit; four is strong but still has a supported gap.
function diagnosticState(rating) {
  return rating === null
    ? "not-assessed"
    : rating === 5
      ? "good"
      : "needs-attention";
}
// Only assessed, sufficiently confident findings contribute. Missing checks never earn zero.
function scoreReport(checks) {
  let numerator = 0;
  let denominator = 0;
  let hasGap = false;
  const breakdown = categories.map((category) => {
    const members = checks.filter(
      (check) => check.category === category.id && check.state !== "advisory",
    );
    const assessed = members.filter(
      (check) =>
        check.rating !== null &&
        check.confidence >= 0.75 &&
        ["good", "needs-attention"].includes(check.state),
    );
    const categoryHasGap = assessed.some((check) => check.rating < 5);
    hasGap ||= categoryHasGap;
    // Average within each criterion first: more excerpts must not increase its
    // share of the rubric relative to another assessed criterion.
    let weight = 0;
    let earned = 0;
    for (const criterion of criteria.filter(
      (item) => item.category === category.id,
    )) {
      const judgments = assessed.filter(
        (check) => check.id.split(":")[0] === criterion.id,
      );
      if (!judgments.length) continue;
      const average =
        judgments.reduce((sum, check) => sum + check.rating, 0) /
        judgments.length;
      weight += criterion.weight;
      earned += (criterion.weight * average) / 5;
    }
    numerator += category.weight * earned;
    denominator += category.weight * weight;
    return {
      ...category,
      score: weight
        ? Math.min(
            categoryHasGap ? 99 : 100,
            Math.round((100 * earned) / weight),
          )
        : null,
      assessed: assessed.length,
      total: members.length,
    };
  });
  return {
    score: denominator
      ? Math.min(hasGap ? 99 : 100, Math.round((100 * numerator) / denominator))
      : null,
    categories: breakdown,
  };
}
module.exports = {
  rubricVersion,
  engineVersion,
  criteria,
  categories,
  ratingAnchors,
  stages,
  stageLabels,
  diagnosticSchema,
  reportSchema,
  reportEnvelopeSchema,
  analysisConsentSchema,
  aiIssueSchema,
  aiIssueMessage,
  scoreReport,
  diagnosticState,
};
