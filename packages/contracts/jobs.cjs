const { z } = require("zod");

const jobStatusSchema = z.enum([
  "saved",
  "applied",
  "interviewing",
  "offer",
  "rejected",
  "withdrawn",
  "accepted",
  "no_response",
]);
const jobConflictReasonSchema = z.enum(["job_revision", "resume_revision"]);
const revisionSchema = z.int().positive().max(2147483646);
const jobDetailsSchema = z.object({
  company: z.string().trim().min(1).max(200),
  role: z.string().trim().min(1).max(200),
  description: z.string().trim().max(50000),
  postingUrl: z.union([
    z.literal(""),
    z
      .url()
      .max(2000)
      .refine((value) => {
        try {
          const url = new URL(value);
          return (
            ["https:", "http:"].includes(url.protocol) &&
            !url.username &&
            !url.password
          );
        } catch {
          return false;
        }
      }),
  ]),
  status: jobStatusSchema,
  appliedOn: z.iso.date().nullable().default(null),
  interviewRound: z.int().min(0).max(20).default(0),
});
const resumeAttachmentSchema = z.object({
  id: z.uuid(),
  expectedRevision: revisionSchema,
});
const createJobSchema = jobDetailsSchema.extend({
  id: z.uuid(),
  resume: resumeAttachmentSchema.optional(),
});
const updateJobSchema = jobDetailsSchema.extend({
  expectedRevision: revisionSchema,
  archived: z.boolean(),
  resume: resumeAttachmentSchema.optional(),
});
const jobProgressEventSchema = z.object({
  status: jobStatusSchema,
  interviewRound: z.int().min(0).max(20),
  occurredAt: z.iso.datetime().nullable(),
});
const deleteJobSchema = z.object({ expectedRevision: revisionSchema });
const recordSubmissionSchema = z.object({
  id: z.uuid(),
  checkpointId: z.uuid(),
  expectedRevision: revisionSchema,
});
const submissionSchema = z.object({
  id: z.uuid(),
  checkpointId: z.uuid().nullable(),
  resumeId: z.uuid().nullable().default(null),
  checkpointName: z.string(),
  resumeTitle: z.string(),
  draftRevision: revisionSchema,
  company: z.string(),
  role: z.string(),
  description: z.string(),
  postingUrl: z.string(),
  createdAt: z.iso.datetime(),
});
const jobSchema = jobDetailsSchema.extend({
  id: z.uuid(),
  revision: revisionSchema,
  archived: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  submissions: z.array(submissionSchema),
  statusHistory: z.array(jobProgressEventSchema).max(1000).default([]),
});
const fitSchema = z.object({
  score: z.int().min(0).max(100),
  label: z.string(),
  suitable: z.boolean(),
  findings: z.array(
    z.object({
      quote: z.string(),
      required: z.boolean(),
      rating: z.string(),
      proof: z.string(),
      improvement: z.string(),
    }),
  ),
});
const jobChangeSchema = z.object({
  index: z.int().nonnegative(),
  before: z.string(),
  after: z.string().trim().min(1).max(3200),
});
const candidateSchema = z.object({
  id: z.string(),
  title: z.string(),
  revision: z.int(),
  lines: z.array(z.string()),
  fit: fitSchema.optional(),
  recommended: z.boolean().optional(),
});
const materialSchema = z.object({
  id: z.uuid(),
  version: z.int(),
  kind: z.enum(["letter", "match", "tailor"]),
  resumeId: z.uuid().optional(),
  source: z.string(),
  title: z.string(),
  stale: z.boolean(),
  text: z.string().optional(),
  candidates: z.array(candidateSchema).optional(),
  changes: z.array(jobChangeSchema).optional(),
});
const jobToolsSchema = z.object({
  profile: candidateSchema.optional(),
  token: z.string(),
  version: z.int(),
  candidates: z.array(candidateSchema),
  history: z.array(materialSchema),
});
// Keep both parts visible within the resume editor's 80-character limit.
function jobDocumentTitle(original, company) {
  const clip = (value, size) =>
    value
      .slice(0, size)
      .replace(/[\uD800-\uDBFF]$/u, "")
      .trimEnd();
  const base = original.trim() || "CV";
  const employer = company.trim();
  if (!employer || base.toLowerCase().endsWith("-" + employer.toLowerCase()))
    return clip(base, 80);
  // A prior approval may already contain the longest suffix that fitted.
  const separator = base.lastIndexOf("-" + clip(employer, 39));
  if (
    separator > 0 &&
    base.slice(separator + 1) === clip(employer, 79 - separator)
  )
    return base;
  const suffix = clip(employer, Math.max(39, 79 - base.length));
  return clip(base, 79 - suffix.length) + "-" + suffix;
}

function jobPdfName(title, letter) {
  const safe = title.replace(/[\\/:*?"<>|\p{Cc}]/gu, "-").trim() || "CV";
  return safe + (letter ? "-Cover-Letter.pdf" : ".pdf");
}

// Prefer explicit qualification sections in long, structured postings. Keep
// mandates elsewhere and fall back to the whole text for ambiguous layouts.
const mandatoryLanguage =
  /\b(?:must|required|mandatory|minimum|essential|needs? to|you.ll need|years?|eligib\w*|authori[sz]\w*|sponsorship|clearance|fluent|proficien\w*)\b/iu;
function jobBrief(description) {
  const lines = [
    ...new Set(
      description
        .split(/\r?\n/u)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  const start = lines.findIndex((s) =>
    /^(?:required qualifications|minimum qualifications|requirements|job requirements|what you.ll need):?$/iu.test(
      s,
    ),
  );
  if (description.length < 3500 || start < 0) return lines.join("\n");
  const end = lines.findIndex(
    (s, i) =>
      i > start &&
      /^(?:benefits|what we offer|compensation|what success looks like|our perks|equal opportunity):?$/iu.test(
        s,
      ),
  );
  if ((end < 0 ? lines.length : end) - start < 6) return lines.join("\n");
  return lines
    .filter(
      (s, i) =>
        (i >= start && (end < 0 || i < end)) || mandatoryLanguage.test(s),
    )
    .join("\n");
}
// Use only current, source-verified requirements. Keep additional explicit
// mandates even if they fell outside the comparison's ten scored passages.
function jobDraftBrief(description, history) {
  const brief = jobBrief(description);
  const report = history.find((m) => m.kind === "match" && !m.stale);
  const findings = report?.candidates?.[0]?.fit?.findings;
  if (
    !findings ||
    findings.length < 2 ||
    !findings.every((f) => f.quote.trim() && brief.includes(f.quote))
  )
    return brief;
  const lines = new Set(
    findings.map((f) => (f.required ? "Required: " : "Preferred: ") + f.quote),
  );
  for (const line of brief.split("\n")) {
    if (
      mandatoryLanguage.test(line) &&
      !findings.some((f) => f.quote.includes(line))
    )
      lines.add(line);
  }
  const focused = [...lines].join("\n");
  return focused.length < brief.length ? focused : brief;
}
function comparisonLines(lines) {
  return [
    ...new Set(
      lines.filter((line) => line.trim() && !line.startsWith("Target role · ")),
    ),
  ];
}
module.exports = {
  jobDraftBrief,
  jobDocumentTitle,
  jobPdfName,
  jobBrief,
  comparisonLines,
  jobToolsSchema,
  jobChangeSchema,
  materialSchema,
  jobConflictReasonSchema,
  jobStatusSchema,
  jobDetailsSchema,
  createJobSchema,
  updateJobSchema,
  deleteJobSchema,
  recordSubmissionSchema,
  submissionSchema,
  jobSchema,
  jobListSchema: z.array(jobSchema),
  resumeAttachmentSchema,
  jobProgressEventSchema,
};
