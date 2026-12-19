import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import {
  criteria,
  aiIssueMessage,
  type AiIssue,
  type AnalysisExcerpt,
  type ReportDiagnostic,
} from "@ogma/contracts/resume-report";
import { diagnostic } from "../resume-report-rules";
import { ResumeAiError, aiFailure, providerFailure } from "./resume-ai-errors";
import {
  planReviewBatches,
  reviewBudget,
  reviewBatchFits,
  type AiReviewProgress,
} from "./resume-ai-batches";

import { semanticRulesFor } from "./resume-semantic-policy";
import {
  openingVerbInstructions,
  semanticReviewInstructions,
  resumeRewriteInstructions,
  resumeRefinementInstructions,
} from "./resume-ai-prompts";
import { formatResumeCounts } from "./resume-metric-style";
import { preservesRewriteNumbers } from "./resume-rewrite-target";
import { reviewUnits } from "./resume-review-text";
import {
  cleanRewriteExample,
  rewriteGuidance,
} from "./resume-rewrite-guidance";
import {
  decodeReviewAssessment,
  reviewFindingSchema,
  validateSemanticFindings,
} from "./resume-ai-findings";
import { reviewResponse } from "./resume-ai-response";
import { providerSchema, tokenBudget } from "./token-budget";
export {
  unavailableSemanticChecks,
  validateSemanticFindings,
} from "./resume-ai-findings";
const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable(),
        message: z.object({
          content: z.string().max(80_000).nullable(),
          refusal: z.string().nullable().optional(),
        }),
      }),
    )
    .min(1),
});

export async function readAnalysisBody(
  response: Response,
  signal?: AbortSignal,
) {
  const reader = response.body?.getReader();
  if (!reader) throw new ResumeAiError({ code: "invalid-response" });
  const chunks: Uint8Array[] = [];
  let length = 0;
  const abort = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    if (signal?.aborted) {
      await reader.cancel();
      signal.throwIfAborted();
    }
    while (true) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      length += value.byteLength;
      if (length > 100_000) {
        await reader.cancel();
        throw new ResumeAiError({ code: "invalid-response" });
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally {
    signal?.removeEventListener("abort", abort);
    reader.releaseLock();
  }
}

@Injectable()
export class ResumeAnalysisAiService implements OnModuleDestroy {
  private readonly shutdown = new AbortController();
  private remainingTokens = Infinity;
  private tokensResetAt = 0;
  private providerRetryAt = 0;
  constructor(protected readonly config: ConfigService) {}
  onModuleDestroy() {
    this.shutdown.abort();
  }
  protected apiKey() {
    return this.config.get<string>("AI_API_KEY")?.trim();
  }
  configuration() {
    const model = this.config.get<string>("AI_MODEL")?.trim() || null;
    const base = this.config.get<string>("AI_BASE_URL")?.trim();
    const key = this.apiKey();
    const provider = "AI";
    let endpoint: string | null = null;
    let valid = false;
    try {
      const url = new URL(base ?? "");
      valid =
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash;
      if (valid) endpoint = url.href.replace(/\/+$/, "");
    } catch {
      /* Missing configuration is an ordinary disabled state. */
    }
    return {
      model,
      provider,
      endpoint,
      available: Boolean(valid && model && key),
    };
  }
  async analyze(
    excerpts: AnalysisExcerpt[],
    onProgress?: (message: string) => Promise<void>,
    signal?: AbortSignal,
    onUpdate?: (state: AiReviewProgress) => Promise<void>,
  ) {
    if (!this.configuration().available || !excerpts.length)
      throw new ResumeAiError({ code: "configuration" });
    const checks: ReportDiagnostic[] = [];
    const cancelled = signal
      ? AbortSignal.any([signal, this.shutdown.signal])
      : this.shutdown.signal;
    const excluded = (parts: AnalysisExcerpt[], issue: AiIssue) =>
      parts.flatMap((excerpt) =>
        semanticRulesFor(excerpt.section).map((rule) => ({
          ...diagnostic(
            rule,
            null,
            aiIssueMessage(issue),
            "Review this excerpt manually or try another run later.",
            [excerpt],
          ),
          id: `${rule}:${excerpt.id}`,
          source: "ai" as const,
          entryLabel: excerpt.entryLabel,
          unitLabel: excerpt.unitLabel,
          reviewUnitId: excerpt.id,
          reviewIssue: issue.code,
          weight:
            (criteria.find((criterion) => criterion.id === rule)?.weight ?? 0) /
            excerpts.length,
        })),
      );
    const canContinue = (issue: AiIssue) =>
      ["output-limit", "invalid-response", "refused", "input-limit"].includes(
        issue.code,
      );
    const notify = async (message: string) => {
      try {
        await onProgress?.(message);
      } catch {
        cancelled.throwIfAborted();
      }
    };
    const batches = planReviewBatches(excerpts);
    const state: AiReviewProgress = {
      requests: 0,
      plannedRequests: batches.length,
      issues: [],
      batches: [],
      progress: {
        totalParts: excerpts.length,
        completedParts: 0,
        firstPart: null,
        lastPart: null,
        phase: "waiting",
      },
    };
    const update = async (issue?: AiIssue) => {
      if (
        issue &&
        !state.issues.some(
          (item) => item.code === issue.code && item.status === issue.status,
        )
      )
        state.issues.push(issue);
      try {
        await onUpdate?.({
          ...state,
          issues: [...state.issues],
          batches: [...state.batches],
          progress: { ...state.progress },
        });
      } catch {
        cancelled.throwIfAborted();
      }
    };
    await update();
    let offset = 0;
    for (const batch of batches) {
      cancelled.throwIfAborted();
      const recordBatch = (assessed: number, issues: AiIssue[]) => {
        state.batches.push({
          number: state.batches.length + 1,
          firstPart: offset + 1,
          lastPart: offset + batch.length,
          assessed,
          total: batch.reduce(
            (sum, part) => sum + semanticRulesFor(part.section).length,
            0,
          ),
          issues,
        });
      };
      const estimate = reviewBudget(batch);
      const budget = estimate.prompt + estimate.completion;
      const waitForBudget = async () => {
        while (
          this.remainingTokens < budget &&
          this.tokensResetAt > Date.now()
        ) {
          const delay = this.tokensResetAt - Date.now();
          if (delay > 60_000)
            throw new ResumeAiError({
              code: "rate-limit",
              retryAfterSeconds: Math.ceil(delay / 1000),
            });
          state.progress = { ...state.progress, phase: "waiting" };
          await update();
          await notify(
            `Reviewed ${offset} of ${excerpts.length} text sections. Waiting for the AI service before the next batch.`,
          );
          await wait(delay + 250, undefined, { signal: cancelled });
        }
      };
      try {
        if (!reviewBatchFits(batch))
          throw new ResumeAiError({ code: "input-limit" });
        await waitForBudget();
        state.progress = {
          ...state.progress,
          firstPart: offset + 1,
          lastPart: offset + batch.length,
          phase: "reviewing",
        };
        await notify(
          `Reviewing text sections ${offset + 1}–${offset + batch.length} of ${excerpts.length}.`,
        );
        await update();
        await waitForBudget();
        state.requests++;
        let findings = await this.analyzeBatch(batch, cancelled);
        const retryKeys = new Set(
          findings
            .filter(
              (check) =>
                check.rating === null &&
                check.reviewIssue &&
                [
                  "inconsistent-rating",
                  "missing-findings",
                  "invalid-response",
                  "duplicate-findings",
                  "quote-mismatch",
                  "incomplete-quote",
                ].includes(check.reviewIssue),
            )
            .map((check) => check.id),
        );
        const recoveryIssues: AiIssue[] = [];
        if (retryKeys.size) {
          // One bounded re-assessment of rejected slots. Never alter a score
          // locally or replace an already validated neighboring judgment.
          try {
            await waitForBudget();
            state.progress = { ...state.progress, phase: "recovering" };
            state.plannedRequests++;
            await update();
            await notify(
              `Checking feedback for text sections ${offset + 1}–${offset + batch.length} of ${excerpts.length}.`,
            );
            await waitForBudget();
            state.requests++;
            const recovered = await this.analyzeBatch(
              batch,
              cancelled,
              retryKeys,
            );
            const accepted = new Map(
              recovered
                .filter(
                  (check) => retryKeys.has(check.id) && check.rating !== null,
                )
                .map((check) => [check.id, check]),
            );
            findings = findings.map((check) => accepted.get(check.id) ?? check);
          } catch (error) {
            cancelled.throwIfAborted();
            recoveryIssues.push(aiFailure(error));
          }
        }
        checks.push(
          ...findings.map((check) => ({
            ...check,
            weight: (check.weight * batch.length) / excerpts.length,
          })),
        );
        const issues = [
          ...new Set(
            findings
              .filter((check) => check.rating === null)
              .map((check) => check.reviewIssue ?? "unsupported-evidence"),
          ),
        ].map((code) => ({ code }));
        issues.push(...recoveryIssues);
        state.progress = {
          ...state.progress,
          completedParts: offset + batch.length,
          firstPart: null,
          lastPart: null,
          phase: "waiting",
        };
        recordBatch(
          findings.filter((check) => check.rating !== null).length,
          issues,
        );
        for (const issue of issues) await update(issue);
        if (!issues.length) await update();
        const stopIssue = recoveryIssues.find((issue) => !canContinue(issue));
        if (stopIssue) {
          checks.push(
            ...excluded(excerpts.slice(offset + batch.length), stopIssue),
          );
          break;
        }
      } catch (error) {
        cancelled.throwIfAborted();
        const issue = aiFailure(error);
        state.progress = {
          ...state.progress,
          completedParts: offset + batch.length,
          firstPart: null,
          lastPart: null,
          phase: "waiting",
        };
        recordBatch(0, [issue]);
        await update(issue);
        const recoverable = canContinue(issue);
        checks.push(
          ...excluded(recoverable ? batch : excerpts.slice(offset), issue),
        );
        if (!recoverable) break;
      }
      offset += batch.length;
    }
    return checks;
  }
  private async analyzeBatch(
    excerpts: AnalysisExcerpt[],
    signal: AbortSignal = this.shutdown.signal,
    requiredKeys?: ReadonlySet<string>,
  ) {
    const response = reviewResponse(excerpts, requiredKeys);
    const output = await this.structuredResponse(
      semanticReviewInstructions,
      response.input,
      response.schema,
      "ogma_resume_findings",
      signal,
      undefined,
      response.completion,
    );
    return validateSemanticFindings(response.findings(output), excerpts);
  }

  async suggestOpeningVerbs(passages: string[], frequentOpeners: string[]) {
    const items = Object.fromEntries(
      passages.map((text, index) => [`p${index + 1}`, text]),
    );
    const schema = z
      .object(
        Object.fromEntries(
          Object.keys(items).map((key) => [
            key,
            z
              .object({
                verb: z.string(),
                assessment: z.enum(["same-action", "changes-action"]),
              })
              .strict(),
          ]),
        ),
      )
      .strict();
    const result = schema.parse(
      await this.structuredResponse(
        openingVerbInstructions,
        { passages: items, frequentOpeners },
        schema,
        "ogma_opening_verbs",
        this.shutdown.signal,
        20_000,
        Math.min(3500, 700 + passages.length * 65),
      ),
    );
    return Object.keys(items).map((key) =>
      result[key].assessment === "same-action" ? result[key].verb.trim() : "",
    );
  }

  async suggestRewrite(input: {
    previousDraft?: string;
    previousQuestion?: string;
    before: string;
    context: string;
    section: string;
    rule: string;
    issue: string;
    relatedFindings?: string[];
    otherOpeningVerbs?: string[];
    detail: string;
    label?: string;
  }) {
    const rule = semanticRulesFor(input.section).find(
      (rule) => rule === input.rule,
    );
    if (!rule) throw new Error("Unsupported rewrite criterion.");
    const refining = Boolean(input.previousDraft);
    const defaultDraft = !refining && !input.detail.trim();
    const replacementText = z.string().trim().min(1).max(4000);
    const exampleText = z.string().trim().min(1).max(400);
    const schema = z
      .object({
        assessment: reviewFindingSchema(rule).shape.assessment,
        supportingQuote: z.string().max(600).nullable(),
        ...(input.relatedFindings?.length && defaultDraft
          ? { addressesRelatedFindings: z.boolean() }
          : {}),
        replacement: replacementText.nullable(),
        question: z.string().max(400).nullable(),
        example: defaultDraft ? exampleText : exampleText.nullable(),
        explanation: z.string().max(600).nullable(),
        needsFactReview: z.boolean(),
      })
      .strict();
    return this.structuredResponse(
      refining ? resumeRefinementInstructions : resumeRewriteInstructions,
      input,
      schema,
      "ogma_resume_rewrite",
      this.shutdown.signal,
      20_000,
      2000,
    ).then((value) => {
      const { assessment, supportingQuote, ...result } = schema.parse(value);
      const preferDigits =
        !input.detail.trim() ||
        (/\b(?:use|write|prefer|format|convert|render|show|as)\b[^.!?]*\b(?:digits?|numeric(?:al)?|numerals?)\b/iu.test(
          input.detail,
        ) &&
          !/\b(?:not|avoid|without|instead of|no)\b[^.!?]*\b(?:digits?|numeric(?:al)?|numerals?|[0-9]+)\b|\b(?:words|spell)\b/iu.test(
            input.detail,
          ));
      const format = (text: string | null) =>
        text && preferDigits ? formatResumeCounts(text) : text;
      const draft = {
        ...result,
        replacement: format(result.replacement),
        example: format(cleanRewriteExample(result.example)),
      };
      if (!defaultDraft) return draft;
      const normalize = (text: string) =>
        formatResumeCounts(text).replace(/\s+/gu, " ").trim().toLowerCase();
      const before = normalize(input.before);
      const after = normalize(draft.replacement ?? "");
      const quote = normalize(supportingQuote ?? "");
      const grounded =
        /[\p{L}\p{N}]/u.test(quote) &&
        [
          input.before,
          ...reviewUnits(input.context)
            .filter((unit) => !unit.contextOnly)
            .map((unit) => unit.text),
        ].some((text) => normalize(text).includes(quote));
      const addsEvidence =
        rule === "clarity" ||
        (!before.includes(quote) && after.includes(quote));
      if (
        after &&
        after !== before &&
        grounded &&
        addsEvidence &&
        result.addressesRelatedFindings !== false &&
        preservesRewriteNumbers(before, quote, after) &&
        !draft.needsFactReview &&
        decodeReviewAssessment(rule, assessment)?.rating === 5
      )
        return draft;
      const fallback = rewriteGuidance(rule, input.context, input.before);
      return {
        ...draft,
        replacement: draft.example,
        needsFactReview: true,
        question: draft.question?.trim() || fallback.question,
      };
    });
  }

  async structuredResponse(
    instructions: string,
    input: unknown,
    schema: z.ZodType,
    name: string,
    signal: AbortSignal = this.shutdown.signal,
    timeoutMs = 30_000,
    completion = 3500,
    deadline = Date.now() + timeoutMs + 15_000,
  ): Promise<unknown> {
    const configuration = this.configuration();
    const key = this.apiKey();
    if (!configuration.available || !configuration.endpoint || !key)
      throw new ResumeAiError({ code: "configuration" });
    const budget = tokenBudget(instructions, input, schema, completion);
    if (!budget.fits) throw new ResumeAiError({ code: "input-limit" });
    // A previous response can report low remaining capacity without rejecting
    // anything. Wait before the first send and recheck if another request
    // changed the reset while we slept. Never replay a delivered POST.
    while (true) {
      signal.throwIfAborted();
      const now = Date.now();
      if (this.providerRetryAt > now)
        throw new ResumeAiError({
          code: "rate-limit",
          status: 429,
          retryAfterSeconds: Math.ceil((this.providerRetryAt - now) / 1000),
        });
      const delay = this.tokensResetAt - now;
      if (
        delay <= 0 ||
        this.remainingTokens >= budget.prompt + budget.completion
      )
        break;
      if (delay + timeoutMs > deadline - now || delay > 60_000)
        throw new ResumeAiError({
          code: "rate-limit",
          retryAfterSeconds: Math.min(86400, Math.ceil(delay / 1000)),
        });
      await wait(delay + 100, undefined, { signal });
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) throw new ResumeAiError({ code: "timeout" });
    const requestSignal = AbortSignal.any([
      signal,
      AbortSignal.timeout(Math.min(timeoutMs, remainingMs)),
    ]);
    const response = await fetch(`${configuration.endpoint}/chat/completions`, {
      method: "POST",
      redirect: "error",
      signal: requestSignal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: this.configuration().model,
        max_completion_tokens: completion,
        reasoning_effort: "low",
        temperature: 0,
        messages: [
          {
            role: "system",
            content: instructions,
          },
          { role: "user", content: JSON.stringify(input) },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name,
            strict: true,
            schema: providerSchema(schema),
          },
        },
      }),
    });
    const remaining = response.headers.get("x-ratelimit-remaining-tokens");
    this.remainingTokens = remaining === null ? Infinity : Number(remaining);
    const reset = response.headers.get("x-ratelimit-reset-tokens") ?? "";
    const resetMs = [...reset.matchAll(/([\d.]+)(ms|h|m|s)/g)].reduce(
      (total, match) =>
        total +
        Number(match[1]) *
          (match[2] === "ms"
            ? 1
            : match[2] === "s"
              ? 1000
              : match[2] === "m"
                ? 60_000
                : match[2] === "h"
                  ? 3_600_000
                  : 0),
      0,
    );
    this.tokensResetAt =
      Date.now() +
      (resetMs || (/^0+(?:\.0+)?(?:ms|s|m|h)?$/.test(reset) ? 0 : 60_000));
    if (!response.ok) {
      let body: unknown = null;
      if ([400, 402, 429].includes(response.status)) {
        try {
          body = JSON.parse(
            await readAnalysisBody(
              response,
              AbortSignal.any([requestSignal, AbortSignal.timeout(1000)]),
            ),
          );
        } catch {
          await response.body?.cancel().catch(() => undefined);
        }
      } else await response.body?.cancel().catch(() => undefined);
      const issue = providerFailure(
        response.status,
        body,
        response.headers.get("retry-after"),
      );
      if (issue.code === "rate-limit" && issue.retryAfterSeconds)
        this.providerRetryAt = Math.max(
          this.providerRetryAt,
          Date.now() + issue.retryAfterSeconds * 1000,
        );
      throw new ResumeAiError(issue);
    }
    try {
      const raw = await readAnalysisBody(response, requestSignal);
      const output = responseSchema.parse(JSON.parse(raw));
      const choice = output.choices[0];
      if (choice.finish_reason === "length")
        throw new ResumeAiError({ code: "output-limit" });
      if (choice.finish_reason === "content_filter" || choice.message.refusal)
        throw new ResumeAiError({ code: "refused" });
      if (choice.finish_reason !== "stop" || !choice.message.content)
        throw new ResumeAiError({ code: "invalid-response" });
      return JSON.parse(choice.message.content) as unknown;
    } catch (error) {
      if (error instanceof ResumeAiError) throw error;
      if (error instanceof SyntaxError || error instanceof z.ZodError)
        throw new ResumeAiError({ code: "invalid-response" });
      throw error;
    }
  }
}
