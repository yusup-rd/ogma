import { z } from "zod";
import {
  criteria,
  type AnalysisExcerpt,
  type ReportDiagnostic,
} from "@ogma/contracts/resume-report";
import { diagnostic } from "../resume-report-rules";
import {
  semanticRules,
  semanticRulesFor,
  quotesCompleteThought,
} from "./resume-semantic-policy";
const observations = {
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
const findingSchema = z.object({
  ruleId: z.enum(semanticRules),
  excerptId: z.string().max(100),
  quote: z.string().min(1).max(600),
  rating: z.int().min(0).max(5).nullable(),
  confidence: z.number().min(0).max(1),
  observation: z.enum(
    Object.keys(observations) as (keyof typeof observations)[],
  ),
});
export const outputSchema = z
  .object({ findings: z.array(findingSchema).max(60) })
  .strict();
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
  const result: ReportDiagnostic[] = [];
  for (const raw of parsed.findings) {
    const parsedFinding = findingSchema.safeParse(raw);
    if (!parsedFinding.success) continue;
    const finding = parsedFinding.data;
    const excerpt = excerpts.find((item) => item.id === finding.excerptId);
    if (excerpt && !semanticRulesFor(excerpt.section).includes(finding.ruleId))
      continue;
    const key = `${finding.ruleId}:${finding.excerptId}`;
    if (
      !excerpt ||
      !finding.quote.trim() ||
      !excerpt.excerpt.includes(finding.quote) ||
      rejected.has(key)
    )
      continue;
    const rule = criteria.find((criterion) => criterion.id === finding.ruleId);
    if (!rule) continue;
    const observation = observations[finding.observation];
    if (observation.rule !== null && observation.rule !== finding.ruleId)
      continue;
    const strong = [
      "specific-evidence",
      "clear-contribution",
      "clear-language",
    ].includes(finding.observation);
    const unclear = [
      "action-unclear",
      "contribution-unclear",
      "sentence-hard-to-follow",
    ].includes(finding.observation);
    const consistent =
      finding.rating !== null &&
      (strong
        ? finding.rating === 5
        : unclear
          ? finding.rating <= 3
          : finding.rating >= 2 && finding.rating <= 4);
    const completeQuoteRequired =
      finding.rating !== null &&
      (finding.rating < 5 || excerpt.partialStart || excerpt.partialEnd);
    const completeQuote =
      !completeQuoteRequired || quotesCompleteThought(finding.quote, excerpt);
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
      [{ ...excerpt, excerpt: finding.quote }],
    );
    result.push({
      ...base,
      id: key,
      confidence: finding.confidence,
      source: "ai",
      // Diagnostic metadata is normalized across parts. Scoring independently
      // averages ratings by criterion, then applies its configured rubric weight.
      weight: rule.weight / excerpts.length,
    });
  }
  for (const ruleId of semanticRules)
    for (const excerpt of excerpts) {
      if (!semanticRulesFor(excerpt.section).includes(ruleId)) continue;
      const key = `${ruleId}:${excerpt.id}`;
      if (!seen.has(key))
        result.push({
          ...diagnostic(
            ruleId,
            null,
            "The provider did not assess this excerpt.",
            "Review it manually or retry the language analysis.",
            [excerpt],
          ),
          id: key,
          source: "ai",
          weight:
            (criteria.find((rule) => rule.id === ruleId)?.weight ?? 0) /
            excerpts.length,
        });
    }
  return result;
}
