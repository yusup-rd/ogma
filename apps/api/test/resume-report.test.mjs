import { test } from "node:test";
import assert from "node:assert/strict";
import { providerFindings } from "./helpers/resume-ai-output.mjs";
import { serialize, deserialize } from "node:v8";
import { Buffer } from "node:buffer";
import { setImmediate } from "node:timers/promises";
import {
  criteria,
  categories,
  scoreReport,
  reportSchema,
} from "@ogma/contracts/resume-report";
import {
  structureDiagnostics,
  exportDiagnostics,
  coverageRating,
  diagnostic,
} from "../dist/resumes/resume-report-rules.js";
import { reportExcerpts } from "../dist/resumes/ai/resume-ai-excerpts.js";
import {
  ResumeAnalysisAiService,
  validateSemanticFindings,
  unavailableSemanticChecks,
} from "../dist/resumes/ai/resume-analysis-ai.service.js";
import { ResumeAnalysisService } from "../dist/resumes/resume-analysis.service.js";
import { getResumeLayout } from "../dist/resume-layouts/layout-catalog.js";
import { layoutDraftSchema } from "../dist/resume-layouts/layout-draft.js";
import { resolveResume } from "@ogma/contracts/resolve-resume";
const structuredClone = (value) => deserialize(serialize(value));

test("provider batches bounded requests and keeps earlier evidence after a later rate limit", async (context) => {
  let calls = 0;
  const excerpts = Array.from({ length: 8 }, (_, index) => ({
    id: `excerpt-${index}`,
    section: "experience",
    field: "description",
    excerpt: `Coordinated supplies for ${index + 1} remote camps.`,
  }));
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    calls++;
    const body = JSON.parse(options.body);
    const batch = JSON.parse(body.messages[1].content);
    assert(batch.length <= 4);
    if (calls === 2) return new globalThis.Response("{}", { status: 429 });
    const findings = batch.flatMap((excerpt) =>
      ["supporting-detail", "ownership", "clarity"].map((ruleId) => ({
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
      })),
    );
    return new globalThis.Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({ findings: providerFindings(findings) }),
            },
          },
        ],
      }),
    );
  });
  const values = {
    AI_BASE_URL: "https://api.groq.com/openai/v1",
    AI_MODEL: "synthetic",
    AI_API_KEY: "synthetic-key",
  };
  const provider = new ResumeAnalysisAiService({
    get: (name) => values[name],
    getOrThrow: (name) => values[name],
  });
  const checks = await provider.analyze(excerpts);
  assert.equal(calls, 2);
  assert.equal(checks.length, 24);
  assert.equal(checks.filter((check) => check.rating === 5).length, 6);
  assert.equal(
    checks.filter((check) => check.state === "not-assessed").length,
    18,
  );
  for (const rule of ["supporting-detail", "ownership", "clarity"]) {
    const expected = criteria.find((criterion) => criterion.id === rule).weight;
    assert(
      Math.abs(
        checks
          .filter((check) => check.id.startsWith(rule + ":"))
          .reduce((sum, check) => sum + check.weight, 0) - expected,
      ) < 0.00001,
    );
  }
});

const blank = () => ({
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
const fixture = () => ({
  ...blank(),
  contact: {
    ...blank().contact,
    firstName: "Alex",
    lastName: "Morgan",
    email: "alex@example.test",
  },
  experience: [
    {
      id: "job-1",
      position: "Coordinator",
      employer: "Example Camp",
      startDate: "2022-01",
      endDate: "2023-02",
      current: false,
      description: rich(
        "Coordinated supply deliveries for three remote camps.",
      ),
      projects: [],
    },
  ],
  skills: [
    {
      id: "skills",
      category: "",
      skills: [{ id: "skill-1", name: "Logistics", level: "" }],
    },
  ],
});
const inspection = (text) => ({
  text,
  headings: ["Experience", "Skills"],
  overflow: false,
  detachedHeadings: false,
  smallText: false,
  pageCount: 1,
  links: [],
});

test("every rating anchor earns proportional partial credit and weights sum to one", () => {
  for (const category of categories)
    assert.equal(
      Math.round(
        criteria
          .filter((rule) => rule.category === category.id)
          .reduce((sum, rule) => sum + rule.weight, 0) * 100,
      ),
      100,
    );
  for (let rating = 0; rating <= 5; rating++) {
    const checks = criteria.map((rule) =>
      diagnostic(rule.id, rating, "Fixture evidence", "Review fixture"),
    );
    assert.equal(scoreReport(checks).score, rating * 20);
    assert(
      scoreReport(checks).categories.every(
        (category) => category.score === rating * 20,
      ),
    );
  }
});
test("missing, advisory and low-confidence checks never earn zero or inflate the denominator", () => {
  const good = diagnostic("text-coverage", 4, "Measured", "Review");
  assert.equal(
    scoreReport([good, ...unavailableSemanticChecks("Disabled")]).score,
    80,
  );
  assert.equal(
    scoreReport([
      { ...diagnostic("clarity", 0, "Uncertain", "Review"), confidence: 0.5 },
      good,
    ]).score,
    80,
  );
  assert.equal(scoreReport([{ ...good, state: "advisory" }]).score, null);
  assert.equal(scoreReport([]).score, null);
});
test("measurement coverage supports all six anchors", () => {
  assert.deepEqual(
    [0, 0.1, 0.5, 0.75, 0.9, 0.98].map(coverageRating),
    [0, 1, 2, 3, 4, 5],
  );
});
test("text preservation counts occurrences, Unicode and reading order", () => {
  const expected = "Experience\nРазработка проекта\nSkills\nSQL SQL SQL SQL";
  const checks = exportDiagnostics(
    fixture(),
    inspection(expected),
    {
      text: "Skills\nSQL\nExperience\nРазработка проекта",
      pageCount: 1,
      links: [],
    },
    "pdf",
  );
  assert(checks.find((check) => check.id === "text-coverage").rating < 5);
  assert(checks.find((check) => check.id === "reading-order").rating < 5);
  const full = exportDiagnostics(
    blank(),
    inspection(expected),
    { text: expected, pageCount: 1, links: [] },
    "pdf",
  );
  assert.equal(full.find((check) => check.id === "text-coverage").rating, 5);
});
test("DOCX geometry stays unassessed; absent optional contact fields are not export failures", () => {
  const checks = exportDiagnostics(
    blank(),
    inspection("Experience\nSkills"),
    { text: "Experience\nSkills", pageCount: null, links: [] },
    "docx",
  );
  for (const id of ["page-fit", "text-size", "field-coverage", "links"])
    assert.equal(checks.find((check) => check.id === id).rating, null);
});
test("structure uses contextual entries, supports students, and never penalizes career breaks", () => {
  const content = fixture();
  content.experience[0].startDate = "2000";
  content.experience[0].endDate = "2001";
  assert.equal(
    structureDiagnostics(content).find((check) => check.id === "dates").rating,
    5,
  );
  content.experience[0].endDate = "1999";
  const dates = structureDiagnostics(content).find(
    (check) => check.id === "dates",
  );
  assert.equal(dates.rating, 0);
  assert.equal(dates.evidence[0].entryId, "job-1");
  content.experience = [];
  content.education = [
    {
      id: "school",
      university: "Example University",
      degree: "BSc",
      fieldOfStudy: "",
      startDate: "",
      endDate: "",
      description: rich(""),
    },
  ];
  assert.equal(
    structureDiagnostics(content).find((check) => check.id === "sections")
      .rating,
    5,
  );
  assert.equal(
    structureDiagnostics(content).find((check) => check.id === "entry-context")
      .rating,
    5,
  );
});
test("consent includes writing beyond twenty parts without dropping long text or contact privacy", () => {
  const content = fixture();
  content.summary = "Разработка интерфейсов";
  content.contact.phone = "PRIVATE_CONTACT";
  content.experience = Array.from({ length: 30 }, (_, index) => ({
    ...content.experience[0],
    id: `job-${index}`,
    description: rich("x".repeat(900)),
  }));
  const excerpts = reportExcerpts(content);
  assert.equal(excerpts.length, 31);
  assert(excerpts.slice(1).every((item) => item.excerpt.length === 900));
  assert.equal(excerpts[0].excerpt, content.summary);
  assert(!JSON.stringify(excerpts).includes("PRIVATE_CONTACT"));
  for (let index = 0; index < 30; index++) {
    assert.equal(
      excerpts
        .filter((item) => item.entryId === `job-${index}`)
        .map((item) => item.excerpt)
        .join(""),
      "x".repeat(900),
    );
  }
});
test("AI evidence must cite the exact selected excerpt and preserve missing judgments", () => {
  const excerpts = reportExcerpts(fixture());
  const finding = {
    ruleId: "supporting-detail",
    excerptId: excerpts[0].id,
    quote: "Coordinated supply deliveries",
    rating: 5,
    confidence: 0.9,
    observation: "specific-evidence",
  };
  const checks = validateSemanticFindings({ findings: [finding] }, excerpts);
  assert.equal(checks.length, 3);
  assert.equal(checks[0].rating, 5);
  assert.equal(checks[1].state, "not-assessed");
  assert(
    validateSemanticFindings(
      { findings: [{ ...finding, quote: "Invented 40% reduction" }] },
      excerpts,
    ).every((check) => check.rating === null),
  );
  assert(
    validateSemanticFindings({ findings: [finding, finding] }, excerpts).every(
      (check) => check.rating === null,
    ),
  );
  assert(
    validateSemanticFindings(
      { findings: [{ ...finding, excerptId: "other" }] },
      excerpts,
    ).every((check) => check.rating === null),
  );
  assert.equal(
    validateSemanticFindings(
      { findings: [{ ...finding, confidence: 0.5 }] },
      excerpts,
    )[0].rating,
    null,
  );
});
test("report history preserves previous results, owner checks and restart recovery", async () => {
  const content = fixture();
  const rows = [];
  const database = {
    analysisRun: {
      create: async ({ data }) => {
        rows.push(structuredClone(data));
      },
      updateMany: async ({ where, data }) => {
        const target = rows.find(
          (row) => row.id === where.id && row.result.status === "running",
        );
        if (!target) return { count: 0 };
        Object.assign(target, structuredClone(data));
        return { count: 1 };
      },
      findMany: async () => [...rows].reverse(),
      findFirst: async ({ where }) =>
        [...rows]
          .reverse()
          .find(
            (row) =>
              (where.id === undefined || row.id === where.id) &&
              row.resumeId === where.resumeId &&
              (where.rubricVersion === undefined ||
                row.rubricVersion === where.rubricVersion) &&
              (!where.result || row.result.status === where.result.equals),
          ),
    },
  };
  const resumes = {
    get: async (owner) => {
      if (owner !== "owner") throw new Error("Forbidden");
    },
    getRenderSnapshot: async (owner, id, revision) => {
      if (owner !== "owner" || revision !== 1) throw new Error("Conflict");
      return { draft: { content }, layout: {}, revision };
    },
  };
  const ai = {
    configuration: () => ({
      available: true,
      model: "synthetic",
      provider: "Synthetic",
    }),
    analyze: async () => {
      throw new Error("429");
    },
  };
  const service = new ResumeAnalysisService(resumes, {}, {}, database, ai);
  const report = {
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
    completedAt: new Date().toISOString(),
    status: "complete",
    stage: "recommendations",
    message: "",
    score: 100,
    checks: [],
    categories: [],
    skills: [],
    ai: { requested: false, model: null, status: "not-requested", message: "" },
  };
  rows.push({
    id: report.id,
    resumeId: "resume",
    rubricVersion: 2,
    result: reportSchema.parse(report),
  });
  await assert.rejects(service.latest("other-owner", "resume", "pdf"));
  const latest = await service.latest("owner", "resume", "pdf");
  assert.equal(latest.result.id, report.id);
  const failed = {
    ...report,
    id: "1663153b-1944-42fc-a8fd-2059999dd70c",
    status: "failed",
    score: null,
    createdAt: new Date(Date.parse(report.createdAt) + 1000).toISOString(),
  };
  rows.push({
    id: failed.id,
    resumeId: "resume",
    rubricVersion: 2,
    result: failed,
  });
  const after = await service.latest("owner", "resume", "pdf");
  assert.equal(after.result.id, report.id);
  assert.equal(after.latestRun.id, failed.id);
  const running = { ...failed, status: "running", completedAt: null };
  rows[1].result = running;
  await service.onModuleInit();
  assert.equal(rows[1].result.status, "failed");
});

test("actual async run persists stages and completes deterministic scoring after a provider failure", async () => {
  const content = fixture();
  Object.assign(content.experience[0], { location: "", employmentType: "" });
  const layout = getResumeLayout("classic");
  const draft = layoutDraftSchema.parse(
    resolveResume(
      {
        schemaVersion: 1,
        layoutId: "classic",
        settings: {},
        hidden: [],
        content,
      },
      layout,
    ),
  );
  const rows = [];
  const updates = [];
  const database = {
    analysisRun: {
      create: async ({ data }) => rows.push(structuredClone(data)),
      updateMany: async ({ where, data }) => {
        updates.push(data.result.stage);
        const target = rows.find(
          (row) => row.id === where.id && row.result.status === "running",
        );
        if (!target) return { count: 0 };
        Object.assign(target, structuredClone(data));
        return { count: 1 };
      },
    },
  };
  const resumes = {
    getRenderSnapshot: async () => ({ draft, layout, revision: 1 }),
  };
  const text =
    "Alex Morgan alex@example.test Experience Coordinated supply deliveries for three remote camps. Skills Logistics";
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const documents = {
    inspectResume: async () => {
      await held;
      return inspection(text);
    },
    printPdf: async () => Buffer.from("synthetic artifact"),
  };
  const extraction = {
    extract: async () => ({ text, pageCount: 1, links: [] }),
  };
  const ai = {
    configuration: () => ({
      available: true,
      model: "synthetic",
      provider: "Synthetic",
    }),
    analyze: async () => {
      throw new Error("429");
    },
  };
  const service = new ResumeAnalysisService(
    resumes,
    documents,
    extraction,
    database,
    ai,
  );
  await assert.rejects(service.run("owner", "resume", 1, "pdf", true));
  assert.equal(rows.length, 0);
  const consent = await service.consent("owner", "resume", 1);
  const started = await service.run(
    "owner",
    "resume",
    1,
    "pdf",
    true,
    consent.fingerprint,
  );
  assert.equal(started.status, "running");
  await assert.rejects(
    service.run("owner", "resume", 1, "pdf", true, consent.fingerprint),
    /progress|running|wait/i,
  );
  release();
  for (
    let count = 0;
    count < 100 && rows[0].result.status === "running";
    count++
  )
    await setImmediate();
  const result = reportSchema.parse(rows[0].result);
  assert.equal(result.status, "complete");
  assert.equal(result.ai.status, "unavailable");
  assert.deepEqual(
    [...new Set(updates)],
    ["parsing", "content", "skills", "recommendations"],
  );
  assert.equal(
    result.score,
    scoreReport(result.checks.filter((check) => check.source !== "ai")).score,
  );
  assert.deepEqual(result.skills, ["Logistics"]);
  assert(result.artifactFingerprint);
});

test("88 percent has visible room for improvement, while all Good means full points", () => {
  const rules = criteria.filter(
    (criterion) => criterion.category === "evidence",
  );
  const checks = [
    diagnostic(rules[0].id, 4, "Specific remaining gap", "Clarify purpose"),
    diagnostic(rules[1].id, 5, "Complete", "Keep"),
  ];
  assert.equal(
    scoreReport(checks).categories.find(
      (category) => category.id === "evidence",
    ).score,
    88,
  );
  assert(checks.some((check) => check.state === "needs-attention"));
  assert.equal(checks[0].rating, 4);
  const complete = rules.map((rule) =>
    diagnostic(rule.id, 5, "Complete", "Keep"),
  );
  assert(complete.every((check) => check.state === "good"));
  assert.equal(scoreReport(complete).score, 100);
});

test("rounding cannot hide a remaining gap behind a perfect category or total score", () => {
  const checks = criteria.flatMap((rule) =>
    Array.from({ length: 100 }, (_, index) => ({
      ...diagnostic(
        rule.id,
        index === 0 && rule.id === "supporting-detail" ? 4 : 5,
        "Reviewed",
        "Keep",
      ),
      id: `${rule.id}:item-${index}`,
    })),
  );
  const result = scoreReport(checks);
  assert.equal(result.score, 99);
  assert.equal(
    result.categories.find((category) => category.id === "evidence").score,
    99,
  );
  assert.equal(
    result.categories.find((category) => category.id === "export").score,
    100,
  );
});

test("excerpt counts cannot change relative criterion weights", () => {
  const support = diagnostic("supporting-detail", 4, "Gap", "Clarify");
  const ownership = diagnostic("ownership", 5, "Complete", "Keep");
  for (const count of [1, 3, 20]) {
    const checks = [
      ownership,
      ...Array.from({ length: count }, (_, index) => ({
        ...support,
        id: `supporting-detail:${index}`,
      })),
    ];
    assert.equal(scoreReport(checks).score, 88);
  }
});
