import { cleanRewriteExample } from "../dist/resumes/ai/resume-rewrite-guidance.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { providerFindings } from "./helpers/resume-ai-output.mjs";
import {
  ResumeAnalysisAiService,
  readAnalysisBody,
} from "../dist/resumes/ai/resume-analysis-ai.service.js";
import { validateSemanticFindings } from "../dist/resumes/ai/resume-ai-findings.js";
import { planReviewBatches } from "../dist/resumes/ai/resume-ai-batches.js";
import { semanticRulesFor } from "../dist/resumes/ai/resume-semantic-policy.js";
import { reviewResponse } from "../dist/resumes/ai/resume-ai-response.js";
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
            content: JSON.stringify({
              findings: providerFindings(changed ?? findings(parts)),
            }),
          },
        },
      ],
    }),
  );

test("required response slots bind one judgment to each eligible part and criterion", () => {
  const parts = [
    ...excerpts(1),
    ...excerpts(1, "summary").map((p) => ({ ...p, id: "profile" })),
  ];
  const request = reviewResponse(parts);
  const values = providerFindings(findings(parts));
  assert.equal(
    request.schema.parse({ findings: values }).findings["clarity:profile"]
      .assessment,
    "clear-language:5",
  );
  assert.equal(Object.keys(values).length, 4);
  const missing = { ...values };
  delete missing["clarity:profile"];
  assert.equal(request.schema.safeParse({ findings: missing }).success, false);
  assert.equal(
    request.schema.safeParse({
      findings: { ...values, invented: values["clarity:profile"] },
    }).success,
    false,
  );
  const checks = validateSemanticFindings(
    request.findings({
      findings: {
        ...values,
        "clarity:profile": {
          ...values["clarity:profile"],
          confidence: "invalid",
        },
      },
    }),
    parts,
  );
  assert.equal(checks.filter((check) => check.rating === 5).length, 3);
  assert.equal(
    checks.find((check) => check.id === "clarity:profile").reviewIssue,
    "invalid-response",
  );
  for (const value of [null, "invalid", 5]) {
    const malformed = validateSemanticFindings(
      request.findings({ findings: { ...values, "clarity:profile": value } }),
      parts,
    );
    assert.equal(
      malformed.find((check) => check.id === "clarity:profile").reviewIssue,
      "invalid-response",
    );
  }
});

test("provider schemas prohibit conflicting scores and observations for every criterion", () => {
  const parts = excerpts(1);
  const request = reviewResponse(parts);
  const valid = providerFindings(findings(parts));
  for (const key of Object.keys(valid)) {
    for (const rating of [0, 1, 2, 3, 4, null]) {
      assert.equal(
        request.schema.safeParse({
          findings: {
            ...valid,
            [key]: {
              ...valid[key],
              assessment: `${valid[key].assessment.split(":")[0]}:${rating ?? "unassessed"}`,
            },
          },
        }).success,
        false,
      );
    }
  }
  const key = "supporting-detail:example-0";
  for (const rating of [2, 3, 4]) {
    assert(
      request.schema.safeParse({
        findings: {
          ...valid,
          [key]: {
            ...valid[key],
            assessment: `implementation-vague:${rating}`,
          },
        },
      }).success,
    );
  }
  for (const observation of ["clear-language", "scope-limited"]) {
    assert.equal(
      request.schema.safeParse({
        findings: {
          ...valid,
          [key]: { ...valid[key], assessment: `${observation}:5` },
        },
      }).success,
      false,
    );
  }
});

test("a conflicting judgment is re-assessed once without replacing valid neighboring findings", async (context) => {
  const parts = excerpts(1).map((part) => ({
    ...part,
    context: part.excerpt,
    contextId: "work",
    unitLabel: "Bullet 1 of 1",
  }));
  let requests = 0;
  let progress;
  const updates = [];
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    requests++;
    const input = JSON.parse(JSON.parse(options.body).messages[1].content);
    const keys = input.flatMap((part) => part.checks.map((check) => check.key));
    if (requests === 2) {
      assert.deepEqual(keys, ["supporting-detail:example-0"]);
      assert.equal(input[0].context, parts[0].context);
    }
    return response(
      parts,
      findings(parts)
        .filter((finding) =>
          keys.includes(`${finding.ruleId}:${finding.excerptId}`),
        )
        .map((finding) => {
          if (finding.ruleId === "supporting-detail")
            return {
              ...finding,
              rating: requests === 1 ? 5 : 3,
              observation: "implementation-vague",
              reviewerNote: "Name the specific change in the reporting system.",
            };
          return { ...finding, reviewerNote: "Original verified feedback." };
        }),
    );
  });
  const checks = await service().analyze(
    parts,
    undefined,
    undefined,
    async (state) => {
      progress = state;
      updates.push(state.progress);
    },
  );
  assert.equal(requests, 2);
  assert.equal(
    checks.find((check) => check.id.startsWith("supporting-detail:")).rating,
    3,
  );
  assert(
    checks
      .filter((check) => !check.id.startsWith("supporting-detail:"))
      .every((check) => check.reviewerNote === "Original verified feedback."),
  );
  assert(checks.every((check) => check.rating !== null));
  assert.deepEqual(progress.issues, []);
  assert.deepEqual(
    progress.batches.map((batch) => [batch.assessed, batch.total]),
    [[3, 3]],
  );
  assert.equal(progress.requests, 2);
  assert.equal(progress.plannedRequests, 2);
  assert(
    updates.some(
      (update) => update.phase === "recovering" && update.completedParts === 0,
    ),
  );
  assert.equal(progress.progress.completedParts, 1);
});

test("persistent mismatches stop after one recovery and retain honest coverage", async (context) => {
  const parts = excerpts(1);
  let requests = 0;
  context.mock.method(globalThis, "fetch", async () => {
    requests++;
    return response(
      parts,
      findings(parts).map((finding) =>
        finding.ruleId === "clarity" ? { ...finding, rating: 4 } : finding,
      ),
    );
  });
  const checks = await service().analyze(parts);
  assert.equal(requests, 2);
  assert.equal(checks.filter((check) => check.rating === 5).length, 2);
  assert.equal(
    checks.find((check) => check.id.startsWith("clarity:")).reviewIssue,
    "invalid-response",
  );
});

test("saved progress follows actual completed sections and current ranges across batches", async (context) => {
  const states = [];
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    const parts = JSON.parse(JSON.parse(options.body).messages[1].content);
    return response(parts);
  });
  await service().analyze(excerpts(5), undefined, undefined, async (state) => {
    states.push(globalThis.structuredClone(state.progress));
  });
  assert.deepEqual(
    states
      .filter((state) => state.phase === "reviewing")
      .map((state) => [state.completedParts, state.firstPart, state.lastPart]),
    [
      [0, 1, 2],
      [2, 3, 4],
      [4, 5, 5],
    ],
  );
  assert.deepEqual(
    states
      .filter((state) => state.phase === "waiting")
      .map((state) => state.completedParts),
    [0, 2, 4, 5],
  );
  assert(states.every((state) => state.totalParts === 5));
});

test("a rate limit during targeted recovery stops later requests and preserves verified feedback", async (context) => {
  let requests = 0;
  let state;
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    requests++;
    if (requests === 2) return new globalThis.Response("{}", { status: 429 });
    const parts = JSON.parse(JSON.parse(options.body).messages[1].content);
    return response(
      parts,
      findings(parts).map((finding, index) =>
        index === 0 ? { ...finding, rating: 4 } : finding,
      ),
    );
  });
  const checks = await service().analyze(
    excerpts(4),
    undefined,
    undefined,
    async (update) => {
      state = update;
    },
  );
  assert.equal(requests, 2);
  assert.equal(checks.filter((check) => check.rating === 5).length, 5);
  assert.equal(
    checks.filter((check) => check.reviewIssue === "rate-limit").length,
    6,
  );
  assert.equal(state.progress.completedParts, 2);
  assert(state.issues.some((issue) => issue.code === "rate-limit"));
});

test("whitespace-only quote differences resolve to original evidence without accepting changed claims", () => {
  const parts = excerpts(1);
  parts[0].excerpt =
    "• Built stock reports for\noperations staff.\n• Maintained imports.";
  const quote = "Built stock reports for operations staff.";
  const valid = findings(parts).map((f) => ({ ...f, quote }));
  const checks = validateSemanticFindings({ findings: valid }, parts);
  assert.equal(checks.filter((check) => check.rating === 5).length, 3);
  assert.equal(
    checks[0].evidence[0].excerpt,
    "Built stock reports for\noperations staff.",
  );
  const invalid = validateSemanticFindings(
    {
      findings: valid.map((f) => ({
        ...f,
        quote: "Built stock reports for 100 operations staff.",
      })),
    },
    parts,
  );
  assert(
    invalid.every(
      (check) =>
        check.rating === null && check.reviewIssue === "quote-mismatch",
    ),
  );
  const omitted = validateSemanticFindings({ findings: [] }, parts);
  assert(omitted.every((check) => check.reviewIssue === "missing-findings"));
});

test("tailored notes survive only alongside supported judgments and remain optional for old results", () => {
  const parts = excerpts(1);
  const note =
    "The action and audience are clear. The named stock reports explain the scope without needing a numeric result.";
  const checks = validateSemanticFindings(
    { findings: findings(parts).map((f) => ({ ...f, reviewerNote: note })) },
    parts,
  );
  assert(checks.every((check) => check.reviewerNote === note));
  const unsupported = validateSemanticFindings(
    {
      findings: findings(parts).map((f) => ({
        ...f,
        quote: "Invented claim.",
        reviewerNote: note,
      })),
    },
    parts,
  );
  assert(unsupported.every((check) => !check.reviewerNote));
  assert(
    validateSemanticFindings({ findings: findings(parts) }, parts).every(
      (check) => !check.reviewerNote,
    ),
  );
});

test("empty instructions return a grounded fix or the same cleaned example for review in one call", async (context) => {
  const cases = [
    {
      rule: "supporting-detail",
      assessment: "specific-evidence:5",
      quote: "SQL",
      replacement: "Built stock reports with SQL.",
      accepted: false,
    },
    {
      rule: "supporting-detail",
      assessment: "specific-evidence:5",
      quote: "inventory discrepancies",
      replacement: "Flagged inventory discrepancies and saved 40 hours.",
      accepted: false,
    },
    {
      rule: "supporting-detail",
      assessment: "specific-evidence:5",
      quote: "inventory discrepancies",
      replacement: "Built reports to flag inventory discrepancies.",
      accepted: true,
    },
    {
      rule: "supporting-detail",
      assessment: "outcome-context-limited:3",
      quote: "inventory discrepancies",
      replacement: "Built reports to flag inventory discrepancies.",
      accepted: false,
    },
    {
      rule: "supporting-detail",
      assessment: "specific-evidence:5",
      quote: "inventory discrepancies",
      replacement: "Improved the reporting process.",
      accepted: false,
    },
    {
      rule: "supporting-detail",
      assessment: "specific-evidence:5",
      quote: "saved 40 hours",
      replacement: "Built reports that saved 40 hours.",
      accepted: false,
    },
    {
      rule: "supporting-detail",
      assessment: "specific-evidence:5",
      quote: "stock reports",
      replacement: "Created stock reports.",
      accepted: false,
    },
    {
      rule: "clarity",
      assessment: "clear-language:5",
      quote: "stock reports",
      replacement: "Built stock reports.",
      accepted: true,
    },
    {
      rule: "clarity",
      assessment: "clear-language:5",
      quote: "stock reports",
      replacement: "I was building stock reports.",
      accepted: false,
    },
    {
      rule: "supporting-detail",
      assessment: "outcome-context-limited:3",
      quote: null,
      detail: "Make it shorter.",
      replacement: "Built reports.",
      accepted: true,
    },
  ];
  let current;
  const fetch = context.mock.method(globalThis, "fetch", async () => {
    const response = {
      assessment: current.assessment,
      supportingQuote: current.quote,
      replacement: current.replacement,
      question: "Which discrepancy did the report identify?",
      example: 'For example: "Built stock reports for the purchasing team."',
      explanation: null,
      needsFactReview: false,
    };
    return new globalThis.Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify(response) },
          },
        ],
      }),
    );
  });
  for (const item of cases) {
    current = item;
    const draft = await service().suggestRewrite({
      before: "I was building stock reports.",
      context: "These reports flagged inventory discrepancies.\nTech: SQL",
      section: "experience",
      rule: item.rule,
      issue: "Improve this passage.",
      detail: item.detail ?? "",
    });
    assert.equal(
      draft.replacement,
      item.accepted
        ? item.replacement
        : "Built stock reports for the purchasing team.",
    );
    assert.equal(draft.example, "Built stock reports for the purchasing team.");
    assert.equal(draft.needsFactReview, !item.accepted);
    if (!item.accepted)
      assert.equal(
        draft.question,
        "Which discrepancy did the report identify?",
      );
  }
  assert.equal(fetch.mock.callCount(), cases.length);
});

test("implementation-vague survives provider decoding, evidence validation and report scoring", async (context) => {
  const parts = excerpts(1);
  context.mock.method(globalThis, "fetch", async () =>
    response(
      parts,
      findings(parts).map((f) =>
        f.ruleId === "supporting-detail"
          ? {
              ...f,
              rating: 4,
              observation: "implementation-vague",
              reviewerNote:
                "The outcome is stated. Name the concrete code change.",
            }
          : f,
      ),
    ),
  );
  const checks = await service().analyze(parts);
  const detail = checks.find((check) =>
    check.id.startsWith("supporting-detail:"),
  );
  assert.equal(detail.rating, 4);
  assert.equal(detail.state, "needs-attention");
  assert(detail.reason.includes("broad practice"));
  assert(detail.action.includes("concrete code or process change"));
  assert(detail.reviewerNote);
  assert(scoreReport(checks).score < 100);
});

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
  assert.deepEqual(
    progress.batches.map((batch) => [batch.assessed, batch.total]),
    [
      [0, 6],
      [6, 6],
    ],
  );
  assert.equal(progress.batches[0].issues[0].code, "output-limit");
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

test("example labels and paired wrappers are removed without changing internal quotations", () => {
  const text = 'Built the "daily totals" report.';
  for (const value of [
    text,
    'For example: "' + text + '"',
    "Example: \u201c" + text + "\u201d",
    '"For example: ' + text + '"',
  ])
    assert.equal(cleanRewriteExample(value), text);
  assert.equal(cleanRewriteExample(null), null);
});

test("a metric correction requests revised text and includes the question the user answered", async (context) => {
  const before = "Developed backend services.";
  const previousDraft =
    "Improved response time from 350 ms to 210 ms for 5,000 transactions.";
  const previousQuestion =
    "Can you confirm the latency and the daily transaction count?";
  const detail = "It was 250 ms. Remove the transaction count.";
  const replacement = "Improved backend response time from 350 ms to 250 ms.";
  context.mock.method(globalThis, "fetch", async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.deepEqual(JSON.parse(body.messages[1].content), {
      before,
      previousDraft,
      previousQuestion,
      detail,
      section: "experience",
      context: before,
      rule: "supporting-detail",
      issue: "Clarify the outcome.",
    });
    assert.match(body.messages[0].content, /latest instructions/);
    assert.equal(
      body.response_format.json_schema.schema.properties.replacement.anyOf[0]
        .type,
      "string",
    );
    return new globalThis.Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                assessment: "specific-evidence:5",
                supportingQuote: null,
                replacement,
                question: null,
                example: null,
                explanation: null,
                needsFactReview: true,
              }),
            },
          },
        ],
      }),
    );
  });
  const draft = await service().suggestRewrite({
    before,
    previousDraft,
    previousQuestion,
    detail,
    section: "experience",
    context: before,
    rule: "supporting-detail",
    issue: "Clarify the outcome.",
  });
  assert.equal(draft.replacement, replacement);
});

test("a numeric refinement displays 4 even when the model repeats four", async () => {
  const ai = service();
  const previousDraft =
    "Delivered sites for four small\u2011business clients using React.js.";
  ai.structuredResponse = async () => ({
    assessment: "specific-evidence:5",
    supportingQuote: null,
    replacement: previousDraft,
    question: null,
    example: null,
    explanation: null,
    needsFactReview: true,
  });
  const input = {
    before: "Delivered sites for 3+ clients.",
    previousDraft,
    section: "experience",
    context: previousDraft,
    rule: "supporting-detail",
    issue: "Clarify the scope.",
    detail: "Write four as a numeral.",
  };
  assert.equal(
    (await ai.suggestRewrite(input)).replacement,
    previousDraft.replace("four", "4"),
  );
  assert.equal(
    (
      await ai.suggestRewrite({
        ...input,
        detail: "Spell the number out in words.",
      })
    ).replacement,
    previousDraft,
  );
});

test("metric formatting preserves compound quantities and factual differences", async () => {
  const { formatResumeCounts } =
    await import("../dist/resumes/ai/resume-metric-style.js");
  const { preservesRewriteNumbers } =
    await import("../dist/resumes/ai/resume-rewrite-target.js");
  assert.equal(
    formatResumeCounts("Served over four clients for twenty-four months."),
    "Served over 4 clients for twenty-four months.",
  );
  assert.equal(
    preservesRewriteNumbers("Served four clients.", "", "Served 4 clients."),
    true,
  );
  assert.equal(
    preservesRewriteNumbers("Served 3+ clients.", "", "Served 4 clients."),
    false,
  );
});

test("a default draft covering only the selected issue falls back to the combined example", async () => {
  const ai = service();
  ai.structuredResponse = async (instructions, input, schema) => {
    assert.match(instructions, /all relatedFindings/);
    assert.deepEqual(input.relatedFindings, [
      "Identify the users of the report.",
    ]);
    const response = {
      assessment: "clear-language:5",
      supportingQuote: "stock reports",
      replacement: "Built stock reports.",
      question: "Who used the reports?",
      example:
        "Built stock reports for purchasing staff to spot inventory discrepancies before ordering.",
      explanation: null,
      needsFactReview: false,
      addressesRelatedFindings: false,
    };
    assert(schema.safeParse(response).success);
    return response;
  };
  const result = await ai.suggestRewrite({
    before: "I was building stock reports.",
    context: "I was building stock reports.",
    section: "experience",
    rule: "clarity",
    issue: "Use a direct action verb.",
    relatedFindings: ["Identify the users of the report."],
    detail: "",
  });
  assert.equal(
    result.replacement,
    "Built stock reports for purchasing staff to spot inventory discrepancies before ordering.",
  );
  assert.equal(result.needsFactReview, true);
});

for (const recovery of [false, true]) {
  test(`shared token resets are rechecked after sleeping during ${recovery ? "recovery" : "normal batches"}`, async (context) => {
    context.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    const ai = service();
    let calls = 0;
    let extendedReset = 0;
    let extension;
    context.after(() => globalThis.clearTimeout(extension));
    ai.analyzeBatch = async (parts) => {
      calls++;
      if (calls === 1) {
        ai.remainingTokens = 0;
        ai.tokensResetAt = Date.now() + 1000;
        extension = globalThis.setTimeout(() => {
          extendedReset = Date.now() + 2000;
          ai.tokensResetAt = extendedReset;
        }, 20);
      } else {
        assert(extendedReset > 0);
        assert(Date.now() >= extendedReset);
      }
      const valid = validateSemanticFindings(
        { findings: findings(parts) },
        parts,
      );
      return recovery && calls === 1
        ? valid.map((check) => ({
            ...check,
            rating: null,
            reviewIssue: "missing-findings",
          }))
        : valid;
    };
    const pending = ai.analyze(excerpts(recovery ? 1 : 4));
    await setImmediate();
    assert.equal(calls, 1);
    context.mock.timers.tick(20);
    context.mock.timers.tick(1230);
    await setImmediate();
    assert.equal(calls, 1, "the extended reset must postpone the next request");
    context.mock.timers.tick(1020);
    const checks = await pending;
    assert.equal(calls, 2);
    assert(checks.every((check) => check.rating === 5));
  });
}

test("contextual batches preserve every target and repeat context when entries split", async () => {
  const { reportExcerpts } =
    await import("../dist/resumes/ai/resume-ai-excerpts.js");
  const { resumeDocumentSchema } =
    await import("@ogma/contracts/resume-workspace");
  const p = (text) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const input = resumeDocumentSchema.parse({
    schemaVersion: 1,
    layoutId: "classic",
    settings: {},
    hidden: [],
    content: {
      contact: {
        firstName: "Alex",
        lastName: "Morgan",
        pronouns: "",
        email: "",
        phone: "",
        address: "",
        website: "",
        github: "",
        linkedin: "",
      },
      targetTitle: "",
      summary: "",
      experience: Array.from({ length: 5 }, (_, entry) => ({
        id: "work-" + entry,
        position: "Engineer",
        employer: "Example",
        location: "",
        employmentType: "",
        startDate: "",
        endDate: "",
        current: false,
        projects: [],
        description: {
          type: "doc",
          content: Array.from({ length: entry === 0 ? 8 : 1 }, (_, i) =>
            p("Built report " + i + "."),
          ),
        },
      })),
      education: [],
      projects: [],
      skills: [],
      languages: [],
      certifications: [],
      awards: [],
      volunteering: [],
      publications: [],
    },
  }).content;
  const targets = reportExcerpts(input),
    batches = planReviewBatches(targets);
  assert.deepEqual(
    batches.flat().map((part) => part.id),
    targets.map((part) => part.id),
  );
  assert(batches.length >= 3);
  const splitEntry = batches.filter((batch) =>
    batch.some((part) => part.contextId === targets[0].contextId),
  );
  assert(splitEntry.length > 1);
  for (const batch of splitEntry) {
    assert.equal(
      batch.find((part) => part.contextId === targets[0].contextId).context,
      targets[0].context,
    );
  }
  for (const batch of batches) {
    assert(batch.length * 3 <= 18);
    assert(new Set(batch.map((part) => part.contextId)).size <= 4);
    for (const part of batch.filter((part) => part.context !== undefined)) {
      assert.equal(
        part.context,
        targets.find((target) => target.contextId === part.contextId).context,
      );
    }
  }
});

test("oversized singleton is excluded without a provider request and later passages still run", async () => {
  const input = [
    {
      id: "large",
      section: "experience",
      field: "description",
      excerpt: "Built " + "features ".repeat(1300),
      context: "Built " + "features ".repeat(1300),
      contextId: "large",
    },
    {
      id: "small",
      section: "experience",
      field: "description",
      excerpt: "Built stock reports.",
      context: "Built stock reports.",
      contextId: "small",
    },
  ];
  const ai = service();
  let calls = 0;
  ai.structuredResponse = async (_instructions, parts) => {
    calls++;
    assert.equal(parts[0].id, "small");
    return {
      findings: Object.fromEntries(
        parts[0].checks.map((check) => [
          check.key,
          {
            assessment: {
              "supporting-detail": "specific-evidence:5",
              ownership: "clear-contribution:5",
              clarity: "clear-language:5",
            }[check.criterion],
            confidence: 1,
            reviewerNote: null,
          },
        ]),
      ),
    };
  };
  let final;
  const checks = await ai.analyze(input, undefined, undefined, (state) => {
    final = state;
  });
  assert.equal(calls, 1);
  assert.equal(
    checks.filter((check) => check.reviewIssue === "input-limit").length,
    3,
  );
  assert.equal(checks.filter((check) => check.rating === 5).length, 3);
  assert.equal(final.progress.completedParts, 2);
  assert.equal(final.progress.firstPart, null);
});
test("question-only refinements pass the provider response boundary", async () => {
  const ai = service();
  ai.structuredResponse = async (_instructions, _input, schema) =>
    schema.parse({
      assessment: "insufficient-context:unassessed",
      supportingQuote: null,
      replacement: null,
      question: "Which reports?",
      example: null,
      explanation: null,
      needsFactReview: false,
    });
  const result = await ai.suggestRewrite({
    before: "Built reports.",
    context: "Built reports.",
    previousDraft: "Created stock reports.",
    detail: "Make it clearer.",
    section: "experience",
    rule: "clarity",
    issue: "Name the reports.",
  });
  assert.equal(result.replacement, null);
  assert.equal(result.question, "Which reports?");
});

test("Retry-After dates retain their delay and respect the daily cap", async (t) => {
  const { providerFailure } =
    await import("../dist/resumes/ai/resume-ai-errors.js");
  t.mock.method(Date, "now", () => 1700000000000);
  assert.equal(
    providerFailure(429, {}, new Date(Date.now() + 45000).toUTCString())
      .retryAfterSeconds,
    45,
  );
  assert.equal(providerFailure(429, {}, "1.5").retryAfterSeconds, 2);
  assert.equal(
    providerFailure(429, {}, new Date(Date.now() + 172800000).toUTCString())
      .retryAfterSeconds,
    86400,
  );
});

test("opening verb candidates require context-specific action equivalence", async () => {
  const ai = service();
  ai.structuredResponse = async (_instructions, _input, schema) =>
    schema.parse({
      p1: { verb: "Led", assessment: "changes-action" },
      p2: { verb: "Created", assessment: "same-action" },
    });
  assert.deepEqual(
    await ai.suggestOpeningVerbs(
      ["Built report filters.", "Built stock dashboards."],
      [],
    ),
    ["", "Created"],
  );
});
