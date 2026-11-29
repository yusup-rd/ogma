import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ResumeAnalysisAiService,
  readAnalysisBody,
} from "../dist/resumes/ai/resume-analysis-ai.service.js";
import { validateSemanticFindings } from "../dist/resumes/ai/resume-ai-findings.js";
import { planReviewBatches } from "../dist/resumes/ai/resume-ai-batches.js";
import { semanticRulesFor } from "../dist/resumes/ai/resume-semantic-policy.js";
import {
  reportSchema,
  aiIssueMessage,
  scoreReport,
} from "@ogma/contracts/resume-report";

const service = () =>
  new ResumeAnalysisAiService({
    get: (key) =>
      ({
        AI_BASE_URL: "https://provider.example/v1",
        AI_API_KEY: "synthetic-key",
        AI_MODEL: "synthetic",
      })[key],
    getOrThrow: () => "synthetic-key",
  });
const excerpts = (count, section = "experience") =>
  Array.from({ length: count }, (_, index) => ({
    id: `example-${index}`,
    section,
    field: "description",
    excerpt: "Built stock reports for operations staff.",
  }));
const findings = (parts) =>
  parts.flatMap((part) =>
    semanticRulesFor(part.section).map((ruleId) => ({
      ruleId,
      excerptId: part.id,
      quote: part.excerpt,
      rating: 5,
      confidence: 0.9,
      observation: {
        clarity: "clear-language",
        ownership: "clear-contribution",
        "supporting-detail": "specific-evidence",
      }[ruleId],
    })),
  );
const response = (parts, changed) =>
  new globalThis.Response(
    JSON.stringify({
      choices: [
        {
          finish_reason: "stop",
          message: {
            content: JSON.stringify({ findings: changed ?? findings(parts) }),
          },
        },
      ],
    }),
  );

test("batches bound expected findings and retain every part, including non-Latin writing", () => {
  const input = excerpts(10);
  const batches = planReviewBatches(input);
  assert.deepEqual(batches.flat(), input);
  assert.equal(batches.length, 5);
  assert(
    batches.every(
      (batch) =>
        batch.length <= 4 &&
        batch.reduce(
          (sum, part) => sum + semanticRulesFor(part.section).length,
          0,
        ) <= 6,
    ),
  );
  assert.equal(planReviewBatches(excerpts(4, "summary")).length, 1);
  const long = excerpts(2).map((part) => ({
    ...part,
    excerpt: "界".repeat(600),
  }));
  assert.equal(planReviewBatches(long).length, 2);
});

test("one invalid finding and conflicting duplicates exclude only the affected judgment", () => {
  const input = excerpts(2);
  const valid = findings(input);
  const mixed = validateSemanticFindings(
    {
      findings: valid.map((finding, index) =>
        index === 0 ? { ...finding, quote: "Invented content." } : finding,
      ),
    },
    input,
  );
  assert.equal(mixed.filter((check) => check.rating === 5).length, 5);
  const duplicate = validateSemanticFindings(
    { findings: [...valid, valid[0]] },
    input,
  );
  assert.equal(duplicate.filter((check) => check.rating === 5).length, 5);
  for (const invalid of [
    { ...valid[0], quote: "Invented content." },
    { ...valid[0], observation: "clear-language" },
    { ...valid[0], confidence: 0.2 },
  ]) {
    for (const rows of [
      [...valid, invalid],
      [invalid, ...valid],
    ]) {
      const checks = validateSemanticFindings({ findings: rows }, input);
      assert.equal(checks.filter((check) => check.rating === 5).length, 6);
    }
  }
});

test("long provider reset times preserve valid results and stop before an early request", async (context) => {
  let requests = 0;
  let progress;
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    requests++;
    const parts = JSON.parse(JSON.parse(options.body).messages[1].content);
    const result = response(parts);
    result.headers.set("x-ratelimit-remaining-tokens", "0");
    result.headers.set("x-ratelimit-reset-tokens", "2m");
    return result;
  });
  const result = await service().analyze(
    excerpts(4),
    undefined,
    undefined,
    async (state) => {
      progress = state;
    },
  );
  assert.equal(requests, 1);
  assert.equal(result.filter((check) => check.rating === 5).length, 6);
  assert.equal(result.filter((check) => check.rating === null).length, 6);
  assert.equal(progress.requests, 1);
  assert.equal(progress.issues[0].code, "rate-limit");
  assert(progress.issues[0].retryAfterSeconds > 60);
});

test("unreadable model output is isolated to its batch while later valid batches finish", async (context) => {
  let requests = 0;
  let progress;
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    requests++;
    const parts = JSON.parse(JSON.parse(options.body).messages[1].content);
    return requests === 1
      ? new globalThis.Response(
          JSON.stringify({
            choices: [{ finish_reason: "length", message: { content: "{" } }],
          }),
        )
      : response(parts);
  });
  const result = await service().analyze(
    excerpts(4),
    undefined,
    undefined,
    async (state) => {
      progress = state;
    },
  );
  assert.equal(requests, 2);
  assert.equal(result.filter((check) => check.rating === 5).length, 6);
  assert.equal(result.filter((check) => check.rating === null).length, 6);
  assert.equal(progress.issues[0].code, "output-limit");
  assert.equal(progress.requests, 2);
});

test("provider failures retain safe actionable reasons and stop further requests", async (context) => {
  let next;
  context.mock.method(globalThis, "fetch", async () => {
    if (next instanceof Error) throw next;
    return next;
  });
  const cases = [
    [401, {}, "authentication"],
    [403, {}, "authentication"],
    [
      429,
      {
        error: {
          code: "rate_limit_exceeded",
          message: "Tokens per minute exceeded",
        },
      },
      "rate-limit",
    ],
    [
      429,
      {
        error: {
          code: "insufficient_quota",
          message: "Private error text",
          failed_generation: "PRIVATE_RESUME_TEXT",
        },
      },
      "quota",
    ],
    [503, {}, "provider-error"],
    [504, {}, "timeout"],
    [402, {}, "quota"],
    [
      429,
      {
        error: {
          code: "rate_limit_exceeded",
          message: "Tokens per day exceeded",
        },
      },
      "quota",
    ],
    [
      400,
      {
        error: {
          code: "json_validate_failed",
          message: "Invalid generation about billing reports",
        },
      },
      "invalid-response",
    ],
  ];
  for (const [status, body, code] of cases) {
    next = new globalThis.Response(JSON.stringify(body), {
      status,
      headers: { "retry-after": "30" },
    });
    let progress;
    const result = await service().analyze(
      excerpts(1),
      undefined,
      undefined,
      async (state) => {
        progress = state;
      },
    );
    assert(result.every((check) => check.rating === null));
    assert.equal(progress.issues[0].code, code);
    assert.equal(progress.issues[0].status, status);
    assert.equal(progress.requests, 1);
    assert(!JSON.stringify(progress).includes("PRIVATE"));
    assert(aiIssueMessage(progress.issues[0]));
  }
  for (const [error, code] of [
    [new TypeError("PRIVATE_URL"), "network"],
    [new globalThis.DOMException("PRIVATE", "TimeoutError"), "timeout"],
  ]) {
    next = error;
    let progress;
    await service().analyze(
      excerpts(1),
      undefined,
      undefined,
      async (state) => {
        progress = state;
      },
    );
    assert.equal(progress.issues[0].code, code);
    assert(!JSON.stringify(progress).includes("PRIVATE"));
  }
});

test("aborting a stalled response cancels its stream", async () => {
  const controller = new globalThis.AbortController();
  let cancelled = false;
  const body = new globalThis.ReadableStream({
    cancel() {
      cancelled = true;
    },
  });
  const pending = readAnalysisBody(
    new globalThis.Response(body),
    controller.signal,
  );
  controller.abort(new globalThis.DOMException("Timed out", "TimeoutError"));
  await assert.rejects(pending, (error) => error.name === "TimeoutError");
  assert(cancelled);
});

test("old saved AI metadata remains readable and provider wording stays generic", () => {
  assert.equal(
    reportSchema.shape.ai.parse({
      requested: true,
      model: "synthetic",
      status: "unavailable",
      message: "Legacy",
    }).issues,
    undefined,
  );
  assert.equal(service().configuration().provider, "AI");
});

test("incomplete edge sentences cannot earn full credit, while complete later sentences can", () => {
  const input = [
    {
      ...excerpts(1)[0],
      excerpt: "for operations staff. Built stock reports.",
      partialStart: true,
    },
  ];
  const full = findings(input)[0];
  assert.equal(
    validateSemanticFindings(
      { findings: [{ ...full, quote: "for operations staff." }] },
      input,
    )[0].rating,
    null,
  );
  assert.equal(
    validateSemanticFindings(
      { findings: [{ ...full, quote: "Built stock reports." }] },
      input,
    )[0].rating,
    5,
  );
});

test("criterion scores are identical across uneven provider batches and a flat assessment", async (context) => {
  const input = excerpts(5).map((part, index) => ({
    ...part,
    section: index === 0 ? "summary" : index === 3 ? "education" : "experience",
  }));
  const graded = (parts) =>
    findings(parts).map((finding) => {
      if (Number(finding.excerptId.split("-").at(-1)) % 2 === 0) return finding;
      return {
        ...finding,
        rating: 3,
        observation: {
          clarity: "wording-vague",
          ownership: "scope-limited",
          "supporting-detail": "outcome-context-limited",
        }[finding.ruleId],
      };
    });
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    const batch = JSON.parse(JSON.parse(options.body).messages[1].content);
    return response(batch, graded(batch));
  });
  assert.deepEqual(
    planReviewBatches(input).map((batch) => batch.length),
    [2, 2, 1],
  );
  const batched = await service().analyze(input);
  const flat = validateSemanticFindings({ findings: graded(input) }, input);
  assert.deepEqual(scoreReport(batched), scoreReport(flat));
});
