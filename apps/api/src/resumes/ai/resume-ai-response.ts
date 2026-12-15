import { z } from "zod";
import type { AnalysisExcerpt } from "@ogma/contracts/resume-report";
import { semanticRulesFor } from "./resume-semantic-policy";
import {
  reviewFindingSchema,
  decodeReviewAssessment,
} from "./resume-ai-findings";

// Required object keys give each requested judgment exactly one response slot.
// An array cannot enforce uniqueness of an excerpt/criterion pair.
export function reviewResponse(
  excerpts: AnalysisExcerpt[],
  requiredKeys?: ReadonlySet<string>,
) {
  const tasks = excerpts.flatMap((excerpt) =>
    semanticRulesFor(excerpt.section)
      .map((ruleId) => ({
        key: `${ruleId}:${excerpt.id}`,
        excerptId: excerpt.id,
        ruleId,
      }))
      .filter((task) => !requiredKeys || requiredKeys.has(task.key)),
  );
  // Reuse each criterion schema so the provider receives one definition,
  // while retaining a distinct required response slot for every judgment.
  const definitions = new Map(
    [...new Set(tasks.map((t) => t.ruleId))].map((rule) => [
      rule,
      reviewFindingSchema(rule),
    ]),
  );
  const fields = Object.fromEntries(
    tasks.map((task) => [task.key, definitions.get(task.ruleId)!]),
  );
  const schema = z.object({ findings: z.object(fields).strict() }).strict();
  return {
    schema,
    completion: Math.min(3500, 850 + tasks.length * 145),
    input: excerpts.map((excerpt, index) => ({
      ...excerpt,
      context: excerpts
        .slice(0, index)
        .some((item) => reviewEntryKey(item) === reviewEntryKey(excerpt))
        ? undefined
        : excerpt.context,
      contextRef: excerpts.findIndex(
        (item) => reviewEntryKey(item) === reviewEntryKey(excerpt),
      ),
      checks: tasks
        .filter((task) => task.excerptId === excerpt.id)
        .map(({ key, ruleId }) => ({ key, criterion: ruleId })),
    })),
    findings: (output: unknown) => {
      // Validate each slot separately downstream so one bad value cannot erase
      // supported neighboring feedback if a compatible provider ignores schema.
      const record = z
        .object({ findings: z.record(z.string(), z.unknown()) })
        .parse(output).findings;
      return {
        findings: tasks.flatMap((task) => {
          const value = record[task.key];
          const fields =
            typeof value === "object" && value !== null ? value : {};
          const assessment = decodeReviewAssessment(
            task.ruleId,
            "assessment" in fields ? fields.assessment : undefined,
          );
          return Object.hasOwn(record, task.key)
            ? [
                {
                  ...fields,
                  observation: assessment?.observation,
                  rating: assessment?.rating,
                  ruleId: task.ruleId,
                  excerptId: task.excerptId,
                  quote: excerpts.find(
                    (excerpt) => excerpt.id === task.excerptId,
                  )?.excerpt,
                },
              ]
            : [];
        }),
      };
    },
  };
}

export const reviewEntryKey = (excerpt: AnalysisExcerpt) =>
  excerpt.contextId ??
  (excerpt.context === undefined
    ? excerpt.id
    : `${excerpt.section}:${excerpt.entryId ?? "profile"}:${excerpt.field}`);
