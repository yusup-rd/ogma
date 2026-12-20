import type {
  AnalysisExcerpt,
  AiIssue,
  AiBatchResult,
  AiTextProgress,
} from "@ogma/contracts/resume-report";
import { semanticRulesFor } from "./resume-semantic-policy";
import { reviewEntryKey, reviewResponse } from "./resume-ai-response";
import { semanticReviewInstructions } from "./resume-ai-prompts";
import { tokenBudget } from "./token-budget";

export interface AiReviewProgress {
  requests: number;
  plannedRequests: number;
  issues: AiIssue[];
  batches: AiBatchResult[];
  progress: AiTextProgress;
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

// Keep normal entries intact while bounding input and expected judgments.
// Legacy selections retain their original response budget below.
export function planReviewBatches(
  excerpts: AnalysisExcerpt[],
): AnalysisExcerpt[][] {
  if (excerpts.some((excerpt) => excerpt.context !== undefined)) {
    const contexts = new Map(
      excerpts
        .filter((excerpt) => excerpt.context !== undefined)
        .map((excerpt) => [reviewEntryKey(excerpt), excerpt.context]),
    );
    const attachContexts = (items: AnalysisExcerpt[]) =>
      items.map((item, index) => ({
        ...item,
        context: items
          .slice(0, index)
          .some((prior) => reviewEntryKey(prior) === reviewEntryKey(item))
          ? undefined
          : contexts.get(reviewEntryKey(item)),
      }));
    const groups: AnalysisExcerpt[][] = [];
    for (const excerpt of excerpts) {
      const last = groups.at(-1);
      if (last && reviewEntryKey(last[0]) === reviewEntryKey(excerpt))
        last.push(excerpt);
      else groups.push([excerpt]);
    }
    const batches: AnalysisExcerpt[][] = [];
    let batch: AnalysisExcerpt[] = [];
    const fits = (items: AnalysisExcerpt[]) => {
      const judgments = items.reduce(
        (sum, item) => sum + semanticRulesFor(item.section).length,
        0,
      );
      return (
        judgments <= 18 &&
        new Set(items.map(reviewEntryKey)).size <= 4 &&
        reviewBatchFits(attachContexts(items))
      );
    };
    for (const group of groups) {
      if (batch.length && !fits([...batch, ...group])) {
        batches.push(batch);
        batch = [];
      }
      if (fits(group)) {
        batch.push(...group);
        continue;
      }
      // Large entries may need several response batches. Every batch still
      // receives the whole entry; a target bullet is never split or sampled.
      for (const unit of group) {
        if (batch.length && !fits([...batch, unit])) {
          batches.push(batch);
          batch = [];
        }
        if (!fits([unit])) {
          if (batch.length) {
            batches.push(batch);
            batch = [];
          }
          batches.push(attachContexts([unit]));
          continue;
        }
        batch.push(unit);
      }
    }
    if (batch.length) batches.push(batch);
    return batches.map(attachContexts);
  }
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
        responseBudget(candidate) > 3100 ||
        !reviewBatchFits(candidate))
    ) {
      batches.push(batch);
      batch = [];
    }
    batch.push(excerpt);
  }
  if (batch.length) batches.push(batch);
  return batches;
}

export function reviewBudget(batch: AnalysisExcerpt[]) {
  const { input, schema, completion } = reviewResponse(batch);
  return tokenBudget(semanticReviewInstructions, input, schema, completion);
}
export const reviewBatchFits = (batch: AnalysisExcerpt[]) =>
  JSON.stringify(reviewResponse(batch).input).length <= 18000 &&
  reviewBudget(batch).fits;
