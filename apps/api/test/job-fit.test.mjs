import { test } from "node:test";
import assert from "node:assert/strict";
import {
  jobBrief,
  jobMandates,
  jobDraftBrief,
  jobDocumentTitle,
} from "@ogma/contracts/jobs";
import { compare, recommended, scoreFit } from "../dist/jobs/job-fit.js";

test("generic qualification subheadings inherit a preferred section", () => {
  const description = [
    "Preferred qualifications:",
    "Skills:",
    "Knowledge of React.",
    "Experience:",
    "Building websites.",
    "Required skills:",
    "Knowledge of PostgreSQL.",
  ].join("\n");
  assert.deepEqual(jobMandates(description), ["Knowledge of PostgreSQL."]);
  const markdown = [
    "## Preferred qualifications",
    "### Bonus points",
    "Open source contributions.",
    "### Qualifications",
    "Knowledge of React.",
    "Experience:",
    "Building websites.",
    "## Qualifications",
    "Knowledge of PostgreSQL.",
  ].join("\n");
  assert.deepEqual(jobMandates(markdown), ["Knowledge of PostgreSQL."]);
});

const posting = "Build REST APIs and maintain PostgreSQL. React preferred.";
const frontend = ["Published a React component library."];
const fullStack = ["Built REST APIs with PostgreSQL.", "Worked in React."];
const distinctCVs = (count) =>
  Array.from({ length: count }, (_, i) => [...fullStack, "Project " + i]);
const matched = (evidence) => ({
  rating: "matched",
  evidence,
  improvement: "",
});
const partial = { ...matched(0), rating: "partial" };
const missing = { ...matched(-1), rating: "missing" };
const requirement = (quote, results, required = true) => ({
  quote,
  results,
  required,
});
const indexed = (passage, results, required = true) => ({
  passage,
  results: Object.fromEntries(
    results.map(({ rating, evidence }, i) => [
      `cv${i + 1}`,
      rating === "missing" && evidence === -1
        ? "-"
        : (rating === "matched"
            ? "M"
            : rating === "partial"
              ? "P"
              : "invalid") + evidence,
    ]),
  ),
  required,
});
const fake = (...requirements) => ({
  structuredResponse: async () => ({ edits: [], requirements }),
});

test("clipping whitespace in either title component keeps repeated approvals stable", () => {
  for (const [original, company] of [
    ["A".repeat(55), "B".repeat(37) + "  Northstar"],
    ["A".repeat(38) + "  Engineer", "B".repeat(48)],
    ["A".repeat(42), "B".repeat(36) + "   Northstar"],
  ]) {
    const title = jobDocumentTitle(original, company);
    assert.ok(title.length <= 80);
    assert.equal(jobDocumentTitle(title, company), title);
  }
});

test("mandatory sections survive both reductions and ambiguous boundaries retain the entire brief", () => {
  const sections = [
    "Education Requirements:",
    "Bachelor's degree",
    "Required credentials",
    "AWS certification",
    "Requirements",
    "React",
    "TypeScript",
    "SQL",
    "CSS",
    "Testing",
  ];
  const history = [
    {
      kind: "match",
      candidates: [
        {
          fit: {
            findings: [
              { quote: "React", required: true },
              { quote: "SQL", required: true },
            ],
          },
        },
      ],
    },
  ];
  const description = [
    "Our story ".repeat(400).trim(),
    ...sections,
    "Benefits",
    "Lunch",
  ].join("\n");
  assert.equal(jobBrief(description), sections.join("\n"));
  assert.equal(jobDraftBrief(description, history), sections.join("\n"));
  const ambiguous = description.replace(
    "Required credentials",
    "Other qualifications:",
  );
  assert.equal(jobBrief(ambiguous), ambiguous);
  assert.equal(jobDraftBrief(ambiguous, history), ambiguous);
});

test("unassessed mandatory passages prevent recommendations even when all ten assessments match", async () => {
  const skills = Array.from({ length: 10 }, (_, i) => "Technology " + i);
  const [fit] = await compare(
    fake(...skills.map((_, i) => indexed(i + 1, [matched(i)], false))),
    [
      "Requirements",
      ...skills,
      "Security clearance",
      "Preferred",
      "React",
    ].join("\n"),
    [skills],
  );
  assert.equal(fit.score, 100);
  assert.ok(fit.findings.every((f) => f.required));
  assert.equal(recommended([fit]), -1);
  assert.deepEqual(fit.unassessed, ["Security clearance"]);
  const [inline] = await compare(
    fake(indexed(0, [matched(0)]), indexed(1, [matched(1)])),
    posting + " Must speak French.",
    [fullStack],
  );
  assert.deepEqual(inline.unassessed, ["Must speak French."]);
  assert.equal(recommended([inline]), -1);
});

test("later batches use deduplicated requirements and retry duplicate replies", async () => {
  let calls = 0;
  const fits = await compare(
    {
      structuredResponse: async (_, input) => {
        calls++;
        const results = input.candidates.map((c) =>
          matched(Number(c.lines[0].split(" ")[0])),
        );
        if (calls > 1)
          assert.deepEqual(
            input.requirements.map((r) => [r.passage, r.required]),
            [
              [0, true],
              [1, false],
            ],
          );
        const first = indexed(0, results);
        return {
          edits: [],
          requirements:
            calls === 1
              ? [indexed(0, results, false), first, indexed(1, results, false)]
              : calls === 2
                ? [first, first]
                : [first, indexed(1, results, false)],
        };
      },
    },
    posting,
    distinctCVs(5),
  );
  assert.equal(calls, 3);
  assert.ok(fits.every((f) => f.findings.length === 2));
});

test("compare binds each CV's evidence and recommends the suitable existing CV", async () => {
  const ai = fake(
    indexed(0, [missing, matched(1)]),
    indexed(1, [missing, matched(1)]),
    indexed(2, [matched(0), matched(2)], false),
  );
  const fits = await compare(
    ai,
    "Build REST APIs.\nMaintain PostgreSQL. React preferred.",
    [frontend, fullStack],
  );
  assert.deepEqual(
    fits[0].findings.map((f) => f.quote),
    ["Build REST APIs.", "Maintain PostgreSQL.", "React preferred."],
  );
  assert.deepEqual(
    fits.map((f) => f.score),
    [20, 100],
  );
  assert.equal(fits[1].findings[2].proof, fullStack[1]);
  assert.equal(fits[1].label, "Strong match");
  assert.equal(recommended(fits), 1);
  assert.equal(recommended([fits[0]]), -1);
  assert.equal(recommended([fits[1], fits[1]]), 0);
  assert.equal(recommended([]), -1);
});

test("75% with partial required evidence qualifies, optional skills cannot compensate for missing required skills", () => {
  const { score, suitable, label } = scoreFit(
    {
      requirements: [
        requirement("REST APIs", [matched(0)]),
        requirement("PostgreSQL", [partial]),
        requirement("rest   APIs", [matched(0)]),
      ],
    },
    posting,
    [fullStack],
  )[0];
  assert.deepEqual([score, suitable, label], [75, true, "Good match"]);
  const skills = ["Go", "Node", "Java", "Redis", "Kafka", "SQL", "AWS"];
  const fits = scoreFit(
    {
      requirements: skills.map((item, i) =>
        requirement(item, [i ? matched(i) : missing], i === 0),
      ),
    },
    skills.join(", "),
    [skills.slice()],
  );
  assert.equal(fits[0].score, 75);
  assert.equal(recommended(fits), -1);
});

test("one isolated match is insufficient to award a badge", () => {
  assert.equal(
    recommended(
      scoreFit(
        { requirements: [requirement("React", [matched(0)])] },
        posting,
        [frontend],
      ),
    ),
    -1,
  );
});

test("incomplete or misattributed evidence cannot produce a ranking", async () => {
  for (const item of [
    indexed(1, [matched(0)]),
    indexed(99, [missing, missing]),
    indexed(1, [matched(1), matched(2)]),
    indexed(1, [matched(0), matched(0)]),
    indexed(1, [matched(0), matched(1.5)]),
    indexed(1, [matched(0), { ...missing, evidence: 1 }]),
  ])
    await assert.rejects(
      compare(fake(item), posting, [frontend, fullStack]),
      /invalid-response/,
    );
  await assert.rejects(
    compare(fake(), posting, [frontend]),
    /specific requirements/,
  );
});

test("bind results by CV key regardless of response order and exclude target titles", async () => {
  const ai = {
    structuredResponse: async (_, input) => {
      assert.deepEqual(input.candidates[0].lines, []);
      return {
        edits: [],
        requirements: [0, 1].map((passage) => ({
          passage,
          required: true,
          results: {
            cv2: "M0",
            cv1: "-",
          },
        })),
      };
    },
  };
  const fits = await compare(ai, posting, [
    ["Target role · React engineer"],
    fullStack,
  ]);
  assert.equal(recommended(fits), 1);
  assert.equal(fits[0].score, 0);
  assert.equal(fits[1].findings[0].proof, fullStack[0]);
});

test("one invalid comparison can recover, with no partial scores or repeated successful batches", async () => {
  let calls = 0;
  const ai = {
    structuredResponse: async (_, input) => {
      calls++;
      if (calls === 2) return { edits: [], requirements: [indexed(0, [])] };
      return {
        edits: [],
        requirements: [
          indexed(
            0,
            input.candidates.map((c) =>
              matched(Number(c.lines[0].split(" ")[0])),
            ),
          ),
        ],
      };
    },
  };
  const results = await compare(ai, posting, distinctCVs(5));
  assert.equal(calls, 3);
  assert.equal(results.length, 5);
  assert.ok(results.every((f) => f.findings[0].proof === fullStack[0]));
});

test("stop after the recovery budget and do not retry unrelated errors", async () => {
  for (const [count, expected] of [
    [1, 2],
    [20, 1],
  ]) {
    let calls = 0;
    const ai = {
      structuredResponse: async () => {
        calls++;
        return { edits: [], requirements: [indexed(0, [])] };
      },
    };
    await assert.rejects(
      compare(ai, posting, distinctCVs(count)),
      /invalid-response/,
    );
    assert.equal(calls, expected);
  }
  let calls = 0;
  const unavailable = {
    structuredResponse: async () => {
      calls++;
      throw new Error("unavailable");
    },
  };
  await assert.rejects(
    compare(unavailable, posting, [frontend]),
    /unavailable/,
  );
  assert.equal(calls, 1);
});

test("retry only a confirmed connection timeout, with the original prompt", async () => {
  const prompts = [];
  const ai = {
    structuredResponse: async (prompt) => {
      prompts.push(prompt);
      if (prompts.length === 1)
        throw new TypeError("fetch failed", {
          cause: Object.assign(new Error(), {
            code: "UND_ERR_CONNECT_TIMEOUT",
          }),
        });
      return { edits: [], requirements: [indexed(1, [matched(0)])] };
    },
  };
  const [fit] = await compare(ai, posting, [frontend]);
  assert.equal(fit.score, 100);
  assert.equal(prompts.length, 2);
  assert.equal(prompts[0], prompts[1]);
  let attempts = 0;
  await assert.rejects(
    compare(
      {
        structuredResponse: async () => {
          attempts++;
          throw new TypeError("fetch failed", {
            cause: Object.assign(new Error(), { code: "ECONNRESET" }),
          });
        },
      },
      posting,
      [frontend],
    ),
    /fetch failed/,
  );
  assert.equal(attempts, 1);
});

test("reject empty and oversized comparisons before provider calls", async () => {
  let calls = 0;
  const ai = {
    structuredResponse: async () => {
      calls++;
    },
  };
  await assert.rejects(compare(ai, posting, []));
  await assert.rejects(compare(ai, " ", [frontend]));
  await assert.rejects(compare(ai, posting, [["x".repeat(61000)]]));
  await assert.rejects(
    compare(ai, posting, [["🚀界".repeat(3000)]]),
    /input-limit/,
  );
  assert.equal(calls, 0);
});

test("matching uses the consent brief, preserves outside mandates and maps duplicate CVs back to their owners", async () => {
  const description = [
    "About us",
    "Our story ".repeat(400),
    "Must speak French.",
    "Requirements",
    "React",
    "TypeScript",
    "SQL",
    "CSS",
    "Testing",
    "Benefits",
    "Lunch",
    "Work authorization required.",
  ].join("\n");
  const brief = jobBrief(description);
  assert.ok(
    brief.includes("Must speak French.") &&
      brief.includes("authorization required."),
  );
  assert.ok(!brief.includes("Our story") && !brief.includes("Lunch"));
  assert.equal(jobBrief(posting), posting);
  const fits = await compare(
    {
      structuredResponse: async (_, input) => {
        assert.equal(input.candidates.length, 2);
        assert.deepEqual(input.candidates[0].lines, ["0 " + frontend[0]]);
        assert.equal(
          input.description,
          brief
            .split("\n")
            .map((s, i) => i + " " + s)
            .join("\n"),
        );
        return {
          requirements: [indexed(2, [matched(0), matched(2)])],
          edits: [
            { cv: "cv1", passage: 2, text: "Lead with the React library." },
          ],
        };
      },
    },
    description,
    [
      [...frontend, ...frontend],
      fullStack,
      ["Target role · React", ...frontend],
    ],
  );
  assert.equal(fits.length, 3);
  assert.deepEqual(fits[0], fits[2]);
  assert.equal(fits[0].findings[0].improvement, "Lead with the React library.");
  assert.equal(fits[1].findings[0].improvement, "");
});

test("compact large CV verdicts cannot point into a different CV", async () => {
  const lines = Array.from({ length: 40 }, (_, i) => "Item " + i);
  await assert.rejects(
    compare(fake(indexed(0, [matched(0), matched(0)])), posting, [
      frontend,
      lines,
    ]),
    /invalid-response/,
  );
});

test("every comparison batch uses identical requirements and weights", async () => {
  const calls = [];
  const ai = {
    structuredResponse: async (_, input) => {
      calls.push(input);
      return {
        edits: [],
        requirements: [
          indexed(
            0,
            input.candidates.map((c) =>
              matched(Number(c.lines[0].split(" ")[0])),
            ),
          ),
          indexed(
            1,
            input.candidates.map((c) =>
              matched(Number(c.lines[1].split(" ")[0])),
            ),
            false,
          ),
        ],
      };
    },
  };
  const results = await compare(ai, posting, distinctCVs(5));
  assert.equal(results.length, 5);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].requirements, [
    {
      passage: 0,
      text: "Build REST APIs and maintain PostgreSQL.",
      required: true,
    },
    { passage: 1, text: "React preferred.", required: false },
  ]);
  assert.equal(calls[1].description, undefined);
  assert.equal(recommended(results), 0);
});

test("cancel the ranking if a later batch changes a requirement", async () => {
  const ai = {
    structuredResponse: async (_, input) => ({
      edits: [],
      requirements: [
        indexed(
          input.description ? 0 : 1,
          input.candidates.map((c) =>
            matched(Number(c.lines[0].split(" ")[0])),
          ),
        ),
      ],
    }),
  };
  await assert.rejects(
    compare(ai, posting, distinctCVs(5)),
    /invalid-response/,
  );
});

test("oversized aggregate data fits across independent requests", async () => {
  const group = distinctCVs(3).map((lines) => [
    "React ".repeat(2800),
    ...lines,
  ]);
  const results = await compare(
    {
      structuredResponse: async (_, input) => ({
        edits: [],
        requirements: [
          indexed(
            1,
            input.candidates.map((c) =>
              matched(Number(c.lines[0].split(" ")[0])),
            ),
          ),
        ],
      }),
    },
    posting,
    group,
  );
  assert.equal(results.length, 3);
  assert.equal(recommended(results), -1);
});
