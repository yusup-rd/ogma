import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { jobBrief, jobDraftBrief } from "@ogma/contracts/jobs";
import { countTokens } from "gpt-tokenizer/encoding/o200k_harmony";
import { profileEntries } from "../dist/jobs/job-profile.js";
import { generate } from "../dist/jobs/job-fit.js";
import {
  providerSchema,
  tokenBudget,
} from "../dist/resumes/ai/token-budget.js";
import { reviewResponse } from "../dist/resumes/ai/resume-ai-response.js";
import { ResumeAnalysisAiService } from "../dist/resumes/ai/resume-analysis-ai.service.js";

test("18 review judgments share definitions without dropping required checks", () => {
  const parts = Array.from({ length: 6 }, (_, i) => ({
    id: "item-" + i,
    section: "experience",
    excerpt: "Created dashboards.",
  }));
  const { schema, completion } = reviewResponse(parts);
  const compact = providerSchema(schema);
  assert.equal(compact.properties.findings.required.length, 18);
  assert.ok(
    JSON.stringify(compact).length <
      JSON.stringify(z.toJSONSchema(schema)).length / 2,
  );
  assert.ok(reviewResponse(parts.slice(0, 1)).completion < completion);
});

test("the budget accounts for instructions, multilingual data, schema and reserved output", () => {
  const schema = z.strictObject({ a: z.string() });
  const small = tokenBudget("review", ["<|endoftext|>"], schema, 1000);
  assert.ok(small.fits);
  assert.equal(
    tokenBudget("review", ["<|endoftext|>"], schema, 8001 - small.prompt).fits,
    false,
  );
  assert.equal(
    tokenBudget("review", ["你好".repeat(8000)], schema, 500).fits,
    false,
  );
  assert.equal(
    tokenBudget(
      "review",
      [],
      z.enum(Array.from({ length: 2000 }, (_, i) => "criterion" + i)),
      500,
    ).fits,
    false,
  );
});

test("over-budget requests and exhausted provider allowance stop before fetch", async (context) => {
  const ai = new ResumeAnalysisAiService({
    get: (key) =>
      key === "AI_BASE_URL" ? "https://provider.example/v1" : "synthetic",
    getOrThrow: () => "synthetic",
  });
  let calls = 0;
  context.mock.method(globalThis, "fetch", async (_, options) => {
    calls++;
    assert.equal(JSON.parse(options.body).max_completion_tokens, 900);
    return globalThis.Response.json(
      { choices: [{ finish_reason: "stop", message: { content: "{}" } }] },
      {
        headers: {
          "x-ratelimit-remaining-tokens": "0",
          "x-ratelimit-reset-tokens": "30s",
        },
      },
    );
  });
  const run = (text) =>
    ai.structuredResponse(
      "review",
      { text },
      z.strictObject({}),
      "test",
      undefined,
      undefined,
      900,
    );
  await assert.rejects(run("界".repeat(9000)), /input-limit/);
  assert.equal(calls, 0);
  await run("short");
  await assert.rejects(run("short"), /rate-limit/);
  assert.equal(calls, 1);
});

const jobAi = () =>
  new ResumeAnalysisAiService({
    get: (key) =>
      key === "AI_BASE_URL" ? "https://provider.example/v1" : "synthetic",
    getOrThrow: () => "synthetic",
  });
const requestJob = (ai, name) =>
  generate(ai, "Review", {}, z.strictObject({}), name, 900);

test("a draft waits for a comparison refill without replaying either request", async (context) => {
  context.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const ai = jobAi();
  const calls = [];
  context.mock.method(globalThis, "fetch", async (_, options) => {
    calls.push(JSON.parse(options.body).response_format.json_schema.name);
    return globalThis.Response.json(
      { choices: [{ finish_reason: "stop", message: { content: "{}" } }] },
      {
        headers: {
          "x-ratelimit-remaining-tokens": "0",
          "x-ratelimit-reset-tokens": calls.length === 1 ? "38s" : "0s",
        },
      },
    );
  });
  await requestJob(ai, "job_fit");
  const pending = requestJob(ai, "job_profile");
  context.mock.timers.tick(37000);
  assert.deepEqual(calls, ["job_fit"]);
  context.mock.timers.tick(1200);
  await pending;
  await requestJob(ai, "cover_letter");
  assert.deepEqual(calls, ["job_fit", "job_profile", "cover_letter"]);
});

test("provider cooldown blocks repeated clicks and expires without automatic retries", async (context) => {
  context.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const ai = jobAi();
  const mock = context.mock.method(globalThis, "fetch", async () =>
    globalThis.Response.json(
      { error: { message: "rate limit" } },
      { status: 429, headers: { "retry-after": "8" } },
    ),
  );
  const check = (seconds) =>
    assert.rejects(
      requestJob(ai, "job_profile"),
      (e) =>
        e.issue.status === 429 &&
        e.issue.code === "rate-limit" &&
        e.issue.retryAfterSeconds === seconds,
    );
  await check(8);
  context.mock.timers.tick(3000);
  await check(5);
  context.mock.timers.tick(5000);
  assert.equal(mock.mock.callCount(), 1);
  await check(8);
  assert.equal(mock.mock.callCount(), 2);
});

test("drafts reuse current quotes, retain mandates and group only matching CV headings", (t) => {
  const quotes = [
    "Build React components",
    "Write TypeScript",
    "Test with Playwright",
    "Work with designers",
    "Document APIs",
  ];
  const description = [
    ...quotes,
    "Must have SQL.",
    ...Array.from(
      { length: 10 },
      (_, i) =>
        "Office " +
        i +
        " offers team lunches, flexible schedules and a professional development allowance.",
    ),
  ].join("\n");
  const findings = quotes.map((quote, i) => ({ quote, required: i < 3 }));
  const report = { kind: "match", candidates: [{ fit: { findings } }] };
  const brief = jobDraftBrief(description, [report]);
  for (const quote of [...quotes, "Must have SQL."])
    assert.ok(brief.includes(quote));
  assert.match(brief, /Preferred: Document APIs/);
  assert.equal(
    jobDraftBrief(description, [{ ...report, stale: true }]),
    jobBrief(description),
  );
  assert.equal(jobDraftBrief("Changed posting", [report]), "Changed posting");
  const prefix = "Experience — Frontend Developer at Northstar — ";
  const records = Array.from({ length: 8 }, (_, i) => ({
    id: "work",
    prefix,
    text: prefix + "Built component " + i,
  }));
  records.push(
    records[1],
    { id: "work", prefix: "Project — ", text: "Project — Checkout" },
    { id: "other", prefix, text: records[0].text },
  );
  const entries = profileEntries({ records });
  assert.deepEqual(
    entries.map((e) => e.id),
    ["work", "other"],
  );
  assert.deepEqual(entries[0].lines, [
    records[0].text,
    ...records.slice(1, 8).map((r) => r.text.slice(prefix.length)),
    "Project — Checkout",
  ]);
  assert.deepEqual(entries[1].lines, [records[0].text]);
  const tokens = (description, entries) =>
    countTokens(
      JSON.stringify({
        company: "Northstar",
        role: "Frontend Developer",
        description,
        summary: "Web engineer",
        entries,
        instructions: "",
      }),
    );
  const before = tokens(jobBrief(description), [
    { index: 0, lines: records.slice(0, -1).map((r) => r.text) },
    { index: 1, lines: [records.at(-1).text] },
  ]);
  const after = tokens(
    brief,
    entries.map(({ index, lines }) => ({ index, lines })),
  );
  t.diagnostic("Synthetic profile input tokens " + before + " -> " + after);
  assert.ok(after < before);
});
