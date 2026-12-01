import { z } from "zod";
import {
  criteria,
  aiIssueMessage,
  type AiIssue,
  type AnalysisExcerpt,
  type ReportDiagnostic,
} from "@ogma/contracts/resume-report";
import { diagnostic } from "../resume-report-rules";
import {
  semanticRules,
  semanticRulesFor,
  quotesCompleteThought,
  sourceReviewQuote,
} from "./resume-semantic-policy";
const observations = {
  "implementation-vague": {
    rule: "supporting-detail",
    reason:
      "The action is described as a broad practice rather than a concrete change.",
    action:
      "Name the concrete code or process change behind this claim. Keep supported results, and add a documented example or measure where it clarifies the impact.",
  },
  "specific-evidence": {
    rule: "supporting-detail",
    reason:
      "The language review found specific supporting detail in this excerpt.",
    action:
      "Keep the documented action and context. Add an outcome only when supported by your experience.",
  },
  "outcome-context-limited": {
    rule: "supporting-detail",
    reason:
      "The language review found limited outcome or contextual detail in this excerpt.",
    action:
      "Add the purpose, scope or observed result of this action. Numbers are optional and must come from your records.",
  },
  "action-unclear": {
    rule: "supporting-detail",
    reason:
      "The language review could not clearly identify the action in this excerpt.",
    action:
      "State what you did, then explain the relevant context or result without adding unsupported facts.",
  },
  "clear-contribution": {
    rule: "ownership",
    reason:
      "The language review found a clear personal contribution in this excerpt.",
    action:
      "Keep your contribution distinct from the team’s work and preserve the supported scope.",
  },
  "scope-limited": {
    rule: "ownership",
    reason:
      "The language review found room to clarify the scope of your contribution.",
    action:
      "Identify the part you owned, the people or process involved, or the constraints you handled.",
  },
  "contribution-unclear": {
    rule: "ownership",
    reason:
      "The language review could not clearly distinguish your contribution in this excerpt.",
    action:
      "Describe your own responsibilities or decisions. Do not claim ownership of work you did not do.",
  },
  "clear-language": {
    rule: "clarity",
    reason: "The language review found clear wording in this excerpt.",
    action:
      "Keep the precise wording and verify that the surrounding context supports it.",
  },
  "wording-vague": {
    rule: "clarity",
    reason:
      "The language review identified wording that could be more precise in this excerpt.",
    action:
      "Replace vague phrasing with the specific action or subject already supported by your experience.",
  },
  "sentence-hard-to-follow": {
    rule: "clarity",
    reason: "The language review found this excerpt difficult to follow.",
    action:
      "Separate independent ideas, clarify the subject, and remove words that do not add meaning.",
  },
  "grammar-needs-review": {
    rule: "clarity",
    reason: "The language review flagged this excerpt for a grammar check.",
    action:
      "Check the quoted phrase’s grammar and punctuation in its original language before changing it.",
  },
  "insufficient-context": {
    rule: null,
    reason: "The excerpt provides insufficient context for this judgment.",
    action:
      "Review the surrounding CV context manually. This finding does not affect the score.",
  },
} as const;
export const findingSchema = z.object({
  ruleId: z.enum(semanticRules),
  excerptId: z.string().max(100),
  quote: z.string().min(1).max(32000),
  rating: z.int().min(0).max(5).nullable(),
  confidence: z.number().min(0).max(1),
  reviewerNote: z.string().max(240).nullable().optional(),
  observation: z.enum(
    Object.keys(observations) as (keyof typeof observations)[],
  ),
});
const observationRatings: Record<
  keyof typeof observations,
  readonly (number | null)[]
> = {
  "specific-evidence": [5],
  "clear-contribution": [5],
  "clear-language": [5],
  "implementation-vague": [2, 3, 4],
  "outcome-context-limited": [2, 3, 4],
  "scope-limited": [2, 3, 4],
  "wording-vague": [2, 3, 4],
  "grammar-needs-review": [2, 3, 4],
  "action-unclear": [0, 1, 2, 3],
  "contribution-unclear": [0, 1, 2, 3],
  "sentence-hard-to-follow": [0, 1, 2, 3],
  "insufficient-context": [null],
};

// Encode the same rubric constraints used by validation in the provider schema.
// An independent score and global observation enum permits contradictory pairs.
const reviewAssessments = (rule: (typeof semanticRules)[number]) =>
  (Object.keys(observations) as (keyof typeof observations)[])
    .filter(
      (key) =>
        observations[key].rule === rule || observations[key].rule === null,
    )
    .flatMap((observation) =>
      observationRatings[observation].map((rating) => ({
        key: `${observation}:${rating ?? "unassessed"}`,
        observation,
        rating,
      })),
    );

export const reviewFindingSchema = (rule: (typeof semanticRules)[number]) =>
  z
    .object({
      assessment: z.enum(reviewAssessments(rule).map((item) => item.key)),
      confidence: findingSchema.shape.confidence,
      reviewerNote: z.string().max(240).nullable(),
    })
    .strict();

export const decodeReviewAssessment = (
  rule: (typeof semanticRules)[number],
  value: unknown,
) => reviewAssessments(rule).find((item) => item.key === value);
export function unavailableSemanticChecks(
  message: string,
  excerpts?: AnalysisExcerpt[],
): ReportDiagnostic[] {
  if (excerpts)
    return excerpts.flatMap((excerpt) =>
      semanticRulesFor(excerpt.section).map((id) => ({
        ...diagnostic(
          id,
          null,
          message,
          "Review this writing yourself or run Resume Check again.",
          [excerpt],
        ),
        id: `${id}:${excerpt.id}`,
        source: "ai" as const,
        weight:
          (criteria.find((criterion) => criterion.id === id)?.weight ?? 0) /
          Math.max(1, excerpts.length),
      })),
    );
  return semanticRules.map((id) => ({
    ...diagnostic(
      id,
      null,
      message,
      "Review your writing yourself, or choose Run Resume Check to include AI writing feedback.",
    ),
    source: "ai",
  }));
}

export function validateSemanticFindings(
  value: unknown,
  excerpts: AnalysisExcerpt[],
): ReportDiagnostic[] {
  const parsed = z
    .object({ findings: z.array(z.unknown()).max(60) })
    .strict()
    .parse(value);
  const seen = new Set<string>();
  const rejected = new Set<string>();
  const failures = new Map<string, AiIssue["code"]>();
  const result: ReportDiagnostic[] = [];
  for (const raw of parsed.findings) {
    const parsedFinding = findingSchema.safeParse(raw);
    if (!parsedFinding.success) {
      const identity = findingSchema
        .pick({ ruleId: true, excerptId: true })
        .safeParse(raw);
      if (identity.success)
        failures.set(
          `${identity.data.ruleId}:${identity.data.excerptId}`,
          "invalid-response",
        );
      continue;
    }
    const finding = parsedFinding.data;
    const excerpt = excerpts.find((item) => item.id === finding.excerptId);
    if (excerpt && !semanticRulesFor(excerpt.section).includes(finding.ruleId))
      continue;
    const key = `${finding.ruleId}:${finding.excerptId}`;
    const quote = excerpt
      ? sourceReviewQuote(excerpt.excerpt, finding.quote)
      : null;
    if (!excerpt || rejected.has(key)) continue;
    if (!quote) {
      failures.set(key, "quote-mismatch");
      continue;
    }
    const rule = criteria.find((criterion) => criterion.id === finding.ruleId);
    if (!rule) continue;
    const observation = observations[finding.observation];
    if (observation.rule !== null && observation.rule !== finding.ruleId) {
      failures.set(key, "inconsistent-rating");
      continue;
    }
    const consistent = observationRatings[finding.observation].includes(
      finding.rating,
    );
    const completeQuoteRequired =
      finding.rating !== null &&
      (finding.rating < 5 || excerpt.partialStart || excerpt.partialEnd);
    const completeQuote =
      !completeQuoteRequired ||
      (excerpt.unitLabel !== undefined &&
        !excerpt.partialStart &&
        !excerpt.partialEnd &&
        quote === excerpt.excerpt) ||
      quotesCompleteThought(quote, excerpt);
    const assessed =
      finding.rating !== null &&
      finding.confidence >= 0.75 &&
      observation.rule !== null &&
      consistent &&
      completeQuote;
    if (seen.has(key)) {
      if (!assessed) continue;
      const index = result.findIndex((check) => check.id === key);
      const existingAssessed = index >= 0 && result[index].rating !== null;
      if (index >= 0) result.splice(index, 1);
      if (existingAssessed) {
        rejected.add(key);
        failures.set(key, "duplicate-findings");
        seen.delete(key);
        continue;
      }
    }
    seen.add(key);
    const base = diagnostic(
      finding.ruleId,
      assessed ? finding.rating : null,
      finding.confidence < 0.75
        ? "AI was not confident enough to assess this writing. It has been left out of your score."
        : !completeQuote
          ? "AI did not quote a complete sentence or bullet for this finding. It has been left out of your score."
          : consistent || finding.rating === null
            ? observation.reason
            : "The language rating and observation disagree. This judgment is not assessed.",
      consistent || finding.rating === null
        ? observation.action
        : "Review the quoted text manually or run a fresh language analysis.",
      [{ ...excerpt, excerpt: quote }],
    );
    result.push({
      ...base,
      id: key,
      confidence: finding.confidence,
      source: "ai",
      entryLabel: excerpt.entryLabel,
      unitLabel: excerpt.unitLabel,
      reviewUnitId: excerpt.id,
      ...(assessed && finding.reviewerNote?.trim()
        ? { reviewerNote: finding.reviewerNote.trim() }
        : {}),
      ...(!assessed
        ? {
            reviewIssue:
              finding.confidence < 0.75
                ? ("low-confidence" as const)
                : !completeQuote
                  ? ("incomplete-quote" as const)
                  : observation.rule === null || finding.rating === null
                    ? ("insufficient-evidence" as const)
                    : ("inconsistent-rating" as const),
          }
        : {}),
      // Diagnostic metadata is normalized across parts. Scoring independently
      // averages ratings by criterion, then applies its configured rubric weight.
      weight: rule.weight / excerpts.length,
    });
  }
  for (const ruleId of semanticRules)
    for (const excerpt of excerpts) {
      if (!semanticRulesFor(excerpt.section).includes(ruleId)) continue;
      const key = `${ruleId}:${excerpt.id}`;
      if (!seen.has(key)) {
        const code = failures.get(key) ?? "missing-findings";
        result.push({
          ...diagnostic(
            ruleId,
            null,
            aiIssueMessage({ code }),
            "Review it manually or retry the language analysis.",
            [excerpt],
          ),
          id: key,
          source: "ai",
          entryLabel: excerpt.entryLabel,
          unitLabel: excerpt.unitLabel,
          reviewUnitId: excerpt.id,
          reviewIssue: code,
          weight:
            (criteria.find((rule) => rule.id === ruleId)?.weight ?? 0) /
            excerpts.length,
        });
      }
    }
  const order = new Map(
    excerpts
      .flatMap((excerpt) =>
        semanticRules.map((rule) => `${rule}:${excerpt.id}`),
      )
      .map((key, index) => [key, index]),
  );
  return result.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}
