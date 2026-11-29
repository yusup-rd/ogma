import type {
  AnalysisExcerpt,
  AiIssue,
  AiBatchResult,
} from "@ogma/contracts/resume-report";
import { semanticRulesFor } from "./resume-semantic-policy";

export interface AiReviewProgress {
  requests: number;
  plannedRequests: number;
  issues: AiIssue[];
  batches: AiBatchResult[];
}

const responseBudget = (excerpts: AnalysisExcerpt[]) =>
  1024 +
  excerpts.reduce((sum, excerpt) => {
    const textTokens = Array.from(excerpt.excerpt).reduce(
      (tokens, char) =>
        tokens + (char.charCodeAt(0) < 128 ? 1 / 3 : char.length),
      0,
    );
    return sum + semanticRulesFor(excerpt.section).length * (textTokens + 160);
  }, 0);

// Bound both input parts and expected judgments: four work entries can require
// twelve quoted findings, unlike four summaries. Leave room for reasoning.
export function planReviewBatches(
  excerpts: AnalysisExcerpt[],
): AnalysisExcerpt[][] {
  const batches: AnalysisExcerpt[][] = [];
  let batch: AnalysisExcerpt[] = [];
  for (const excerpt of excerpts) {
    const candidate = [...batch, excerpt];
    const judgments = candidate.reduce(
      (sum, item) => sum + semanticRulesFor(item.section).length,
      0,
    );
    if (
      batch.length &&
      (candidate.length > 4 ||
        judgments > 6 ||
        responseBudget(candidate) > 3100)
    ) {
      batches.push(batch);
      batch = [];
    }
    batch.push(excerpt);
  }
  if (batch.length) batches.push(batch);
  return batches;
}
