import { reportExcerpts } from "../dist/resumes/ai/resume-ai-excerpts.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { providerFindings } from "./helpers/resume-ai-output.mjs";

test("review part limits reject values that cannot make Unicode progress", () => {
  for (const limit of [0, 1, -1, 2.5, NaN, Infinity])
    assert.throws(() => splitReviewParagraph("😀 text", limit), RangeError);
  assert.deepEqual(splitReviewParagraph("😀😀", 2), ["😀", "😀"]);
});
import { Buffer } from "node:buffer";
import { setImmediate } from "node:timers/promises";
import mammoth from "mammoth";
import {
  exportDiagnostics,
  structureDiagnostics,
} from "../dist/resumes/resume-report-rules.js";
import {
  ResumeAnalysisAiService,
  readAnalysisBody,
  validateSemanticFindings,
} from "../dist/resumes/ai/resume-analysis-ai.service.js";
import { ResumeAnalysisService } from "../dist/resumes/resume-analysis.service.js";
import { reportContentForDraft } from "../dist/resumes/resume-report-content.js";
import { wordReportInputs } from "../dist/resumes/resume-word-report-inputs.js";
import { getResumeLayout } from "../dist/resume-layouts/layout-catalog.js";
import { layoutDraftSchema } from "../dist/resume-layouts/layout-draft.js";
import { resolveResume, bulletKey } from "@ogma/contracts/resolve-resume";
import {
  analysisConsentSchema,
  reportSchema,
} from "@ogma/contracts/resume-report";
import {
  reviewParagraphs,
  splitReviewParagraph,
  reviewPartEdges,
} from "../dist/resumes/ai/resume-review-text.js";

const empty = () => ({
  contact: {
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    linkedin: "",
    github: "",
    website: "",
    address: "",
    pronouns: "",
  },
  targetTitle: "",
  summary: "",
  experience: [],
  education: [],
  projects: [],
  skills: [],
  certifications: [],
  awards: [],
  volunteering: [],
  publications: [],
});
const rich = (text) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
const inspect = (text, links = []) => ({
  text,
  links,
  headings: [],
  overflow: false,
  smallText: false,
  detachedHeadings: false,
  pageCount: 1,
});
const config = {
  AI_BASE_URL: "https://api.groq.com/openai/v1",
  AI_MODEL: "synthetic",
  AI_API_KEY: "synthetic",
};
const provider = () =>
  new ResumeAnalysisAiService({
    get: (name) => config[name],
    getOrThrow: (name) => config[name],
  });
const findingsFor = (excerpts) =>
  excerpts.flatMap((excerpt) =>
    ["supporting-detail", "ownership", "clarity"].map((ruleId) => ({
      ruleId,
      excerptId: excerpt.id,
      quote: excerpt.excerpt,
      rating: 5,
      confidence: 0.9,
      observation: {
        "supporting-detail": "specific-evidence",
        ownership: "clear-contribution",
        clarity: "clear-language",
      }[ruleId],
    })),
  );

const storedReport = (status = "complete") => ({
  id: "c80ca54e-e787-4c3d-9095-3b5972bb14f5",
  draftRevision: 1,
  fingerprint: "fixture",
  format: "pdf",
  rubricVersion: 2,
  engineVersion: "fixture",
  parserVersion: "fixture",
  rendererVersion: "fixture",
  artifactFingerprint: "fixture",
  createdAt: new Date().toISOString(),
  completedAt: status === "running" ? null : new Date().toISOString(),
  status,
  stage: "recommendations",
  message: "",
  score: status === "complete" ? 100 : null,
  checks: [],
  categories: [],
  skills: [],
  ai: { requested: false, model: null, status: "not-requested", message: "" },
});

test("review context keeps uppercase continuations, explicit bullets and separate entries without changing the CV", () => {
  const paragraph = (text) => rich(text).content[0];
  const bullet = (text, id) => ({
    type: "bulletList",
    content: [
      {
        type: "listItem",
        attrs: { id },
        content: (Array.isArray(text) ? text : [text]).map(paragraph),
      },
    ],
  });
  const description = {
    type: "doc",
    content: [
      paragraph("Tech Stack: TypeScript, PostgreSQL"),
      bullet(
        ["Improved API response", "time by 25% through query tuning."],
        "first",
      ),
      bullet(["supported five user", "roles."], "second"),
      bullet("maintained test coverage.", "third"),
      paragraph("Separate unfinished paragraph"),
      paragraph(""),
      paragraph("another separate paragraph"),
    ],
  };
  const original = JSON.stringify(description);
  const [rawContext] = reviewParagraphs(description);
  const context = rawContext;
  assert(
    context.includes("Improved API response time by 25% through query tuning."),
  );
  assert(context.includes("• supported five user roles."));
  assert(context.includes("• maintained test coverage."));
  assert(context.includes("Separate unfinished paragraph"));
  assert(context.includes("another separate paragraph"));
  assert.equal(JSON.stringify(description), original);
  const content = empty();
  content.experience = [
    { id: "one", position: "Engineer", employer: "Example", description },
    {
      id: "two",
      position: "Tester",
      employer: "Second",
      description: rich("roles at a different employer."),
    },
  ];
  const excerpts = reportExcerpts(content);
  assert.equal(excerpts.at(-1).excerpt, "roles at a different employer.");
  assert.equal(excerpts[0].label, "Experience — Engineer at Example");
  assert.equal(excerpts.at(-1).label, "Experience — Tester at Second");
});

test("imported award bullets join uppercase event continuations without consuming explicit gaps or following bullets", () => {
  for (const [start, continuation] of [
    [
      "Awarded a certificate for organizing UNIVERSITY",
      "International Arts Night 2024 (IAN2024)",
    ],
    [
      "Получил благодарность за организацию УНИВЕРСИТЕТ",
      "Международный культурный вечер 2024 (МКВ2024)",
    ],
  ]) {
    const paragraph = (text) => rich(text).content[0];
    const bullet = (text) => ({
      type: "bulletList",
      content: [{ type: "listItem", content: [paragraph(text)] }],
    });
    const description = {
      type: "doc",
      content: [
        bullet(start),
        paragraph(continuation),
        bullet("Received an academic distinction"),
      ],
    };
    const content = empty();
    content.education = [
      {
        id: "school",
        degree: "Computing",
        university: "Example University",
        description,
      },
    ];
    const original = JSON.stringify(content);
    const [part] = reportExcerpts(content);
    assert(part.excerpt.includes(`${start} ${continuation}`));
    assert(part.excerpt.includes("\n• Received an academic distinction"));
    assert.equal(JSON.stringify(content), original);
    description.content.splice(1, 0, paragraph(""));
    assert(reportExcerpts(content)[0].excerpt.includes(`${start}\n\n`));
  }
});

test("project and education context retains proper names, acronyms and non-Latin continuation lines", () => {
  const content = empty();
  const description = (...lines) => ({
    type: "doc",
    content: lines.map((text) => rich(text).content[0]),
  });
  content.projects = [
    {
      id: "portal",
      name: "Auto Portal",
      description: description(
        "Built a customer portal serving organizations across the",
        "Northern Region (NR) and United Arab Emirates (UAE).",
        "Fixed production issues in PHP.",
      ),
    },
  ];
  content.education = [
    {
      id: "school",
      degree: "Computing",
      university: "Example University",
      description: description(
        "Received an award for organizing UNIVERSITY",
        "International Arts Night 2024 (IAN2024)",
        "Подготовил материалы для",
        "Центральной Азии и Европы.",
      ),
    },
  ];
  const selections = reportExcerpts(content);
  assert.equal(selections.length, 2);
  assert(selections[0].excerpt.includes("across the Northern Region (NR)"));
  assert(
    selections[1].excerpt.includes(
      "UNIVERSITY International Arts Night 2024 (IAN2024)",
    ),
  );
  assert(selections[1].excerpt.includes("для Центральной Азии"));
  assert.equal(selections[0].entryId, "portal");
  assert.equal(selections[1].entryId, "school");
  content.projects[0].description = description(
    `${"Supported regional teams ".repeat(15)}successfully.`,
    `${"Developed reliable features ".repeat(7)}serving organizations across the`,
    "Northern Region (NR) and United Arab Emirates (UAE).",
  );
  const continued = reportExcerpts(content).filter(
    (item) => item.entryId === "portal",
  );
  assert(continued.length > 1);
  assert(
    continued.some((item) =>
      item.excerpt
        .replace(/\s+/gu, " ")
        .includes("across the Northern Region (NR)"),
    ),
  );
});

test("AI text unwraps soft lines and hard breaks while keeping bullets, labels and paragraph gaps", () => {
  const content = empty();
  content.summary =
    "Builds reliable systems using TypeScript,\nPostgreSQL and distributed services.";
  content.experience = [
    {
      id: "work",
      position: "Engineer",
      description: {
        type: "doc",
        content: [
          rich("Tech: TypeScript, PostgreSQL").content[0],
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: "Built access controls for five user",
                      },
                      { type: "hardBreak" },
                      { type: "text", text: "roles." },
                    ],
                  },
                ],
              },
            ],
          },
          rich("Link: https://example.test").content[0],
          rich("Another complete paragraph.").content[0],
          { type: "paragraph" },
          rich("Separate paragraph after a blank line").content[0],
        ],
      },
    },
  ];
  const original = JSON.stringify(content);
  const excerpts = reportExcerpts(content);
  assert.equal(
    excerpts[0].excerpt,
    "Builds reliable systems using TypeScript, PostgreSQL and distributed services.",
  );
  assert(
    excerpts[1].excerpt.includes(
      "\n• Built access controls for five user roles.\n\nLink:",
    ),
  );
  assert(
    excerpts[1].excerpt.includes(
      "Another complete paragraph.\n\nSeparate paragraph",
    ),
  );
  assert.equal(JSON.stringify(content), original);
});

test("long writing keeps complete sentences when possible and retains all remaining words and Unicode", () => {
  const sentences = Array.from(
    { length: 8 },
    (_, index) =>
      `Sentence ${index + 1} describes ${"reliable systems ".repeat(12)}clearly.`,
  );
  const text = sentences.join(" ");
  const parts = splitReviewParagraph(text);
  assert(parts.every((part) => part.length <= 600));
  assert.equal(parts.join(" "), text);
  assert(parts.every((part) => part.endsWith(".")));
  const longSentence = "Разработка 🙂 ".repeat(100).trim();
  const wordParts = splitReviewParagraph(longSentence);
  assert.equal(wordParts.join(" "), longSentence);
  assert(
    wordParts.every(
      (part) => part.length <= 600 && !/[\uD800-\uDBFF]$/.test(part),
    ),
  );
});

test("all consent text reaches bounded AI batches beyond twenty selections and one hundred findings", async (context) => {
  const content = empty();
  content.contact.email = "PRIVATE_CONTACT";
  content.experience = Array.from({ length: 36 }, (_, index) => ({
    id: `job-${index}`,
    position: "Coordinator",
    employer: "Example",
    description: rich(`Coordinated deliveries for ${index + 1} sites.`),
  }));
  const excerpts = reportExcerpts(content);
  const consent = analysisConsentSchema.parse({
    expectedRevision: 1,
    excerpts,
    fingerprint: "a".repeat(64),
    provider: "Fixture",
    model: "synthetic",
    available: true,
  });
  assert.equal(consent.excerpts.length, 36);
  assert(!JSON.stringify(consent).includes("PRIVATE_CONTACT"));
  const sent = [];
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    const batch = JSON.parse(JSON.parse(options.body).messages[1].content);
    assert(batch.length <= 4);
    sent.push(...batch);
    return new globalThis.Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                findings: providerFindings(
                  batch.flatMap((excerpt) =>
                    ["supporting-detail", "ownership", "clarity"].map(
                      (ruleId) => ({
                        ruleId,
                        excerptId: excerpt.id,
                        quote: excerpt.excerpt,
                        rating: 5,
                        confidence: 1,
                        observation: {
                          "supporting-detail": "specific-evidence",
                          ownership: "clear-contribution",
                          clarity: "clear-language",
                        }[ruleId],
                      }),
                    ),
                  ),
                ),
              }),
            },
          },
        ],
      }),
    );
  });
  const checks = await provider().analyze(consent.excerpts);
  assert.deepEqual(
    sent.map((part) => {
      const excerpt = { ...part };
      delete excerpt.checks;
      return excerpt;
    }),
    consent.excerpts,
  );
  assert.equal(checks.length, 108);
  assert.equal(
    reportSchema.parse({ ...storedReport(), checks }).checks.length,
    108,
  );
});

test("orphan recovery cannot overwrite a report completed between its read and conditional update", async () => {
  let stored = storedReport("running");
  let racing = true;
  const db = {
    analysisRun: {
      findMany: async () => [{ result: JSON.parse(JSON.stringify(stored)) }],
      findFirst: async ({ where }) =>
        where.rubricVersion === 1 ||
        (where.result && stored.status !== "complete")
          ? null
          : { result: JSON.parse(JSON.stringify(stored)) },
      updateMany: async ({ where, data }) => {
        assert.deepEqual(where.result, { path: ["status"], equals: "running" });
        if (racing) {
          stored = {
            ...stored,
            status: "complete",
            score: 100,
            completedAt: new Date().toISOString(),
          };
          racing = false;
        }
        if (stored.status !== "running") return { count: 0 };
        stored = data.result;
        return { count: 1 };
      },
    },
  };
  const service = new ResumeAnalysisService(
    { get: async () => ({}) },
    {},
    {},
    db,
    { configuration: () => ({ available: false }) },
  );
  const result = await service.latest("owner", "resume", "pdf");
  assert.equal(result.latestRun.status, "complete");
  assert.equal(result.result.score, 100);
  assert.equal(stored.status, "complete");
});

test("latest and history reads that straddle completion select the newest completed report", async () => {
  const first = storedReport();
  const newer = {
    ...first,
    id: "1663153b-1944-42fc-a8fd-2059999dd70c",
    createdAt: new Date(Date.parse(first.createdAt) + 1000).toISOString(),
    score: 80,
  };
  const db = {
    analysisRun: {
      findMany: async () => [{ result: newer }, { result: first }],
      findFirst: async ({ where }) =>
        where.rubricVersion === 1 ? null : { result: first },
    },
  };
  const service = new ResumeAnalysisService(
    { get: async () => ({}) },
    {},
    {},
    db,
    { configuration: () => ({ available: false }) },
  );
  const envelope = await service.latest("owner", "resume", "pdf");
  assert.equal(envelope.result.id, newer.id);
  assert.equal(envelope.latestRun.id, newer.id);
  db.analysisRun.findMany = async () => [
    { result: { ...newer, status: "running", completedAt: null } },
    { result: first },
  ];
  db.analysisRun.findFirst = async ({ where }) =>
    where.rubricVersion === 1 ? null : { result: newer };
  const sameRun = await service.latest("owner", "resume", "pdf");
  assert.equal(sameRun.latestRun.status, "complete");
  assert.equal(sameRun.result.id, newer.id);
});

test("execution deadlines release the owner slot and prevent late rendering from continuing", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const layout = getResumeLayout("classic");
  const draft = layoutDraftSchema.parse(
    resolveResume(
      {
        schemaVersion: 1,
        layoutId: "classic",
        content: empty(),
        settings: {},
        hidden: [],
      },
      layout,
    ),
  );
  const rows = [];
  const finishInspections = [];
  let prints = 0;
  const db = {
    analysisRun: {
      create: async ({ data }) => rows.push(data),
      updateMany: async ({ where, data }) => {
        const row = rows.find(
          (item) => item.id === where.id && item.result.status === "running",
        );
        if (!row) return { count: 0 };
        row.result = JSON.parse(JSON.stringify(data.result));
        return { count: 1 };
      },
    },
  };
  const documents = {
    inspectResume: () =>
      new Promise((resolve) => finishInspections.push(resolve)),
    printPdf: async () => {
      prints++;
      return Buffer.from("fixture");
    },
  };
  const service = new ResumeAnalysisService(
    { getRenderSnapshot: async () => ({ draft, layout, revision: 1 }) },
    documents,
    { extract: async () => ({ text: "Fixture", links: [], pageCount: 1 }) },
    db,
    { configuration: () => ({ available: false }) },
  );
  await service.run("owner", "resume", 1, "pdf");
  context.mock.timers.tick(8 * 60_000);
  await setImmediate();
  assert.equal(rows[0].result.status, "failed");
  await service.run("owner", "resume", 1, "pdf");
  finishInspections[0](inspect("Late fixture"));
  await setImmediate();
  assert.equal(prints, 0);
  finishInspections[1](inspect("Current fixture"));
  for (
    let count = 0;
    count < 100 && rows[1].result.status === "running";
    count++
  )
    await setImmediate();
  assert.equal(rows[0].result.status, "failed");
  assert.equal(rows[1].result.status, "complete");
  assert.equal(prints, 1);
});

test("swapped hyperlink destinations and name substrings do not receive preservation credit", () => {
  const content = empty();
  content.contact.firstName = "Ann";
  const expected = [
    { label: "Portfolio", url: "https://portfolio.example.test" },
    { label: "Writing", url: "https://writing.example.test" },
  ];
  const actual = [
    { ...expected[0], url: expected[1].url, page: 1 },
    { ...expected[1], url: expected[0].url, page: 1 },
  ];
  const result = exportDiagnostics(
    content,
    inspect("Ann Portfolio Writing", expected),
    { text: "Annual review Portfolio Writing", links: actual, pageCount: 1 },
    "pdf",
  );
  assert.equal(result.find((check) => check.id === "field-coverage").rating, 0);
  assert.equal(result.find((check) => check.id === "links").rating, 0);
  content.contact.firstName = "Ann Marie";
  assert.equal(
    exportDiagnostics(
      content,
      inspect("Ann Marie"),
      { text: "Ann\nMarie", links: [], pageCount: 1 },
      "pdf",
    ).find((check) => check.id === "field-coverage").rating,
    5,
  );
});
test("exact repetition uses full paragraphs and retains punctuation distinctions", () => {
  const content = empty();
  content.experience = [
    "x".repeat(650) + " one",
    "x".repeat(650) + " two",
    "Led QA",
    "Led Q&A",
  ].map((text, index) => ({
    id: `job-${index}`,
    position: "Coordinator",
    employer: "Example",
    startDate: "",
    endDate: "",
    projects: [],
    description: rich(text),
  }));
  assert.equal(
    structureDiagnostics(content).find((check) => check.id === "repetition")
      .rating,
    5,
  );
});

test("email separators, exact labels, repeated annotations and trailing paths are preserved independently", () => {
  const content = empty();
  content.contact.email = "ann@example.test";
  const emailResult = (text) =>
    exportDiagnostics(
      content,
      inspect("ann@example.test"),
      { text, links: [], pageCount: 1 },
      "pdf",
    ).find((check) => check.id === "field-coverage").rating;
  assert.equal(emailResult("ann example test"), 0);
  assert.equal(emailResult("ann@\nexample.test"), 5);
  const link = { label: "Portfolio", url: "https://example.test/profile" };
  const rateLinks = (expected, actual) =>
    exportDiagnostics(
      empty(),
      inspect("Portfolio", expected),
      {
        text: "Portfolio archive",
        links: actual.map((target) => ({ ...target, page: 1 })),
        pageCount: 1,
      },
      "pdf",
    ).find((check) => check.id === "links").rating;
  assert.equal(rateLinks([link], [{ ...link, label: "Portfolio archive" }]), 0);
  assert.equal(rateLinks([link], [{ ...link, url: link.url + "/" }]), 0);
  assert.equal(rateLinks([link, link], [link]), 2);
  const order = exportDiagnostics(
    empty(),
    inspect("Headings only"),
    { text: "Headings only", links: [], pageCount: 1 },
    "pdf",
  ).find((check) => check.id === "entry-reading-order");
  assert.equal(order.state, "not-assessed");
  assert.equal(order.rating, null);
});

test("Unicode excerpt limits never split a surrogate pair", () => {
  const content = empty();
  content.summary = "x".repeat(599) + "🙂";
  const excerpt = reportExcerpts(content)[0].excerpt;
  assert.equal(excerpt.length, 599);
  assert(!/[\uD800-\uDBFF]$/.test(excerpt));
});
test("resolved selections remove unchecked bullets before consent or semantic evaluation", () => {
  const content = empty();
  content.experience = [
    {
      id: "job",
      position: "Coordinator",
      employer: "Example",
      startDate: "",
      endDate: "",
      current: false,
      location: "",
      employmentType: "",
      projects: [],
      description: {
        type: "doc",
        content: [
          {
            type: "bulletList",
            content: ["visible", "hidden"].map((id) => ({
              type: "listItem",
              attrs: { id },
              content: [
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text:
                        id === "hidden"
                          ? "PRIVATE_HIDDEN_MARKER"
                          : "Visible coordination work",
                    },
                  ],
                },
              ],
            })),
          },
        ],
      },
    },
  ];
  const layout = getResumeLayout("classic");
  const snapshot = layoutDraftSchema.parse(
    resolveResume(
      {
        schemaVersion: 1,
        layoutId: "classic",
        content,
        settings: {},
        hidden: [bulletKey("job", "hidden")],
        hiddenKeyVersion: 2,
      },
      layout,
    ),
  );
  assert(
    !JSON.stringify(reportExcerpts(snapshot.content)).includes(
      "PRIVATE_HIDDEN_MARKER",
    ),
  );
  assert(
    JSON.stringify(reportExcerpts(snapshot.content)).includes(
      "Visible coordination work",
    ),
  );
  snapshot.content.experience[0].projects = [
    {
      id: "project",
      name: "Project",
      description: rich("PRIVATE_UNRENDERED_PROJECT"),
    },
  ];
  snapshot.style.workProjectTables = false;
  assert(
    !JSON.stringify(
      reportExcerpts(reportContentForDraft(snapshot, layout)),
    ).includes("PRIVATE_UNRENDERED_PROJECT"),
  );
  snapshot.style.workProjectTables = true;
  assert(
    JSON.stringify(
      reportExcerpts(reportContentForDraft(snapshot, layout)),
    ).includes("PRIVATE_UNRENDERED_PROJECT"),
  );
});
test("structured observations cannot inject invented numerical claims into explanations", () => {
  const excerpts = [
    {
      id: "excerpt-1",
      section: "experience",
      field: "description",
      excerpt: "Improved build scripts.",
    },
  ];
  const finding = {
    ...findingsFor(excerpts)[0],
    quote: "build scripts",
    reason: "Achieved a 30% improvement",
    action: "Claim the invented 30% reduction",
  };
  const checks = validateSemanticFindings({ findings: [finding] }, excerpts);
  assert(!JSON.stringify(checks).includes("30%"));
  assert(
    validateSemanticFindings(
      { findings: [{ ...finding, quote: " " }] },
      excerpts,
    ).every((check) => check.rating === null),
  );
  const inconsistent = validateSemanticFindings(
    { findings: [{ ...finding, rating: 0 }] },
    excerpts,
  )[0];
  assert.equal(inconsistent.rating, null);
  assert.equal(inconsistent.state, "not-assessed");
  assert(
    validateSemanticFindings(
      { findings: [{ ...finding, observation: "clear-language" }] },
      excerpts,
    ).every((check) => check.rating === null),
  );
});
test("response byte limits cancel the stream before it is fully buffered", async () => {
  let cancelled = false;
  const body = new globalThis.ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(100_001));
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(readAnalysisBody(new globalThis.Response(body)));
  assert(cancelled);
});
test("transient progress-write failures retain prior semantic batches", async (context) => {
  let calls = 0;
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    calls++;
    assert.equal(options.redirect, "error");
    const excerpts = JSON.parse(JSON.parse(options.body).messages[1].content);
    return new globalThis.Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                findings: providerFindings(findingsFor(excerpts)),
              }),
            },
          },
        ],
      }),
    );
  });
  const excerpts = Array.from({ length: 8 }, (_, index) => ({
    id: `excerpt-${index}`,
    section: "experience",
    field: "description",
    excerpt: "Coordinated camp supplies.",
  }));
  let progress = 0;
  const checks = await provider().analyze(excerpts, async () => {
    if (++progress === 2) throw new Error("Transient database failure");
  });
  assert.equal(calls, 4);
  assert.equal(checks.filter((check) => check.rating !== null).length, 24);
});

test("provider normalization binds consent to endpoint paths and ports without exposing credentials", async () => {
  const values = {
    ...config,
    AI_BASE_URL: " https://provider.example:8443/v1/ ",
  };
  const ai = new ResumeAnalysisAiService({
    get: (key) => values[key],
    getOrThrow: (key) => values[key],
  });
  assert.equal(ai.configuration().endpoint, "https://provider.example:8443/v1");
  const content = empty();
  content.summary = "Coordinated camp supplies.";
  const layout = getResumeLayout("classic");
  const draft = layoutDraftSchema.parse(
    resolveResume(
      {
        schemaVersion: 1,
        layoutId: "classic",
        content,
        settings: {},
        hidden: [],
      },
      layout,
    ),
  );
  const service = new ResumeAnalysisService(
    { getRenderSnapshot: async () => ({ draft, layout, revision: 1 }) },
    {},
    {},
    {},
    ai,
  );
  const first = await service.consent("owner", "resume", 1);
  values.AI_BASE_URL = "https://provider.example:9443/v1";
  const second = await service.consent("owner", "resume", 1);
  assert.notEqual(first.fingerprint, second.fingerprint);
  assert(!JSON.stringify(first).includes("synthetic-key"));
  await assert.rejects(
    service.run("owner", "resume", 1, "pdf", true, first.fingerprint),
  );
});

test("provider errors cancel their response stream", async (context) => {
  let cancelled = false;
  context.mock.method(
    globalThis,
    "fetch",
    async () =>
      new globalThis.Response(
        new globalThis.ReadableStream({
          cancel() {
            cancelled = true;
          },
        }),
        { status: 429 },
      ),
  );
  const checks = await provider().analyze([
    {
      id: "excerpt",
      section: "summary",
      field: "summary",
      excerpt: "Coordinated camp supplies.",
    },
  ]);
  assert(cancelled);
  assert(checks.every((check) => check.rating === null));
});
test("Word checks have independent renamed headings and linked-text expectations", async () => {
  const content = empty();
  content.contact.firstName = "Alex";
  content.contact.website = "https://example.test/";
  content.summary = "Portfolio: https://work.example.test/";
  const layout = getResumeLayout("classic");
  const draft = layoutDraftSchema.parse(
    resolveResume(
      {
        schemaVersion: 1,
        layoutId: "classic",
        content,
        settings: {},
        hidden: [],
        sectionTitles: { summary: "Профиль" },
      },
      layout,
    ),
  );
  const expected = wordReportInputs(draft, layout);
  assert(expected.headings.includes("Профиль"));
  assert(expected.text.includes("work.example.test"));
  let renderedWithChromium = false;
  const rows = [];
  const db = {
    analysisRun: {
      create: async ({ data }) => rows.push(data),
      updateMany: async ({ where, data }) => {
        const target = rows.find(
          (row) => row.id === where.id && row.result.status === "running",
        );
        if (!target) return { count: 0 };
        Object.assign(target, data);
        return { count: 1 };
      },
    },
  };
  const resumes = {
    getRenderSnapshot: async () => ({ draft, layout, revision: 1 }),
  };
  const documents = {
    inspectResume: async () => {
      renderedWithChromium = true;
      throw new Error("Chromium unavailable");
    },
  };
  const extraction = {
    extract: async ({ base64 }) => {
      const bytes = Buffer.from(base64, "base64");
      const raw = await mammoth.extractRawText({ buffer: bytes });
      const html = await mammoth.convertToHtml({ buffer: bytes });
      assert(raw.value.includes("Профиль"));
      assert(raw.value.includes("Portfolio:"));
      assert(html.value.includes('href="https://example.test/"'));
      assert(html.value.includes('href="https://work.example.test/"'));
      const links = [
        ...html.value.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g),
      ].map((match) => ({
        url: match[1],
        label: match[2].replace(/<[^>]*>/g, ""),
        page: 1,
      }));
      return { text: raw.value, links, pageCount: null };
    },
  };
  const service = new ResumeAnalysisService(
    resumes,
    documents,
    extraction,
    db,
    { configuration: () => ({ available: false }) },
  );
  await service.run("owner", "resume", 1, "docx");
  for (
    let count = 0;
    count < 100 && rows[0].result.status === "running";
    count++
  )
    await setImmediate();
  assert.equal(rows[0].result.status, "complete");
  assert.equal(renderedWithChromium, false);
  assert.equal(
    rows[0].result.checks.find((check) => check.id === "text-coverage").rating,
    5,
  );
  assert(Buffer.byteLength(expected.text) > 0);
});

test("word-boundary parts carry incomplete-thought flags without losing text", () => {
  const value =
    "Built " + "reliable ".repeat(100) + "systems. Maintained reports.";
  const parts = splitReviewParagraph(value);
  const edges = reviewPartEdges(value, parts);
  assert.equal(edges[0].partialEnd, true);
  assert.equal(edges[1].partialStart, true);
  assert.equal(edges.at(-1).partialEnd, undefined);
});

test("labels preserve boundaries on both sides while ordinary wraps join", () => {
  const content = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Tech: SQL" }] },
      { type: "paragraph", content: [{ type: "text", text: "Built useful" }] },
      { type: "paragraph", content: [{ type: "text", text: "reports." }] },
    ],
  };
  assert.deepEqual(reviewParagraphs(content), [
    "Tech: SQL\nBuilt useful reports.",
  ]);
});

test("standalone labels and following-list prose retain real boundaries through splitting", () => {
  const content = {
    type: "doc",
    content: [
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Built a service" }],
              },
            ],
          },
        ],
      },
      {
        type: "paragraph",
        content: [{ type: "text", text: "Independent paragraph." }],
      },
    ],
  };
  assert.deepEqual(reviewParagraphs(content), [
    "• Built a service\n\nIndependent paragraph.",
  ]);
  const value = "Tech: SQL\nBuilt tools";
  const parts = splitReviewParagraph(value, 11);
  assert.deepEqual(parts, ["Tech: SQL", "Built tools"]);
  assert.deepEqual(reviewPartEdges(value, parts), [{}, {}]);
  assert.deepEqual(splitReviewParagraph("Tech:\nBuilt tools", 11), [
    "Tech:",
    "Built tools",
  ]);
});

test("summary edge flags use the same soft-wrap normalization as the sent text", () => {
  const content = empty();
  content.summary = "Built useful\nreports.";
  const excerpts = reportExcerpts(content);
  assert.equal(excerpts[0].excerpt, "Built useful reports.");
  assert.equal(excerpts[0].partialStart, undefined);
  assert.equal(excerpts[0].partialEnd, undefined);
  const checks = validateSemanticFindings(
    {
      findings: [
        {
          excerptId: excerpts[0].id,
          ruleId: "clarity",
          observation: "wording-vague",
          rating: 4,
          confidence: 0.9,
          quote: excerpts[0].excerpt,
        },
      ],
    },
    excerpts,
  );
  assert.equal(checks[0].rating, 4);
});

test("hard breaks retain bullet and label starts but ordinary hard wraps rejoin", () => {
  const rich = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Built useful" },
          { type: "hardBreak" },
          { type: "text", text: "reports." },
          { type: "hardBreak" },
          { type: "text", text: "• Fixed defects." },
          { type: "hardBreak" },
          { type: "text", text: "Tech: SQL" },
          { type: "hardBreak" },
          { type: "text", text: "Maintained tools." },
        ],
      },
    ],
  };
  assert.deepEqual(reviewParagraphs(rich), [
    "Built useful reports.\n• Fixed defects.\nTech: SQL\nMaintained tools.",
  ]);
});

test("technology label continuations stay contextual while following accomplishments stay eligible", () => {
  const content = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Tools:" },
          { type: "hardBreak" },
          { type: "text", text: "SQL" },
          { type: "hardBreak" },
          { type: "text", text: "Built tools." },
        ],
      },
    ],
  };
  const [text] = reviewParagraphs(content);
  assert.equal(text, "Tools:\nSQL\nBuilt tools.");
  const excerpt = {
    id: "one",
    section: "projects",
    field: "description",
    excerpt: text,
  };
  const check = (quote) =>
    validateSemanticFindings(
      {
        findings: [
          {
            excerptId: "one",
            ruleId: "supporting-detail",
            observation: "outcome-context-limited",
            rating: 4,
            confidence: 0.9,
            quote,
          },
        ],
      },
      [excerpt],
    ).find((item) => item.id.startsWith("supporting-detail:"));
  assert.equal(check("SQL").rating, null);
  assert.equal(check("Built tools.").rating, 4);
});
