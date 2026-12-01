import { reportExcerpts } from "../dist/resumes/ai/resume-ai-excerpts.js";
import { validateSemanticFindings } from "../dist/resumes/ai/resume-ai-findings.js";
import { rewriteGuidance } from "../dist/resumes/ai/resume-rewrite-guidance.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { resumeDocumentSchema } from "@ogma/contracts/resume-workspace";
import {
  rewriteTarget,
  applyRewrite,
  validateRewriteFacts,
} from "../dist/resumes/ai/resume-rewrite-target.js";
import { ResumeSuggestionsService } from "../dist/resumes/ai/resume-suggestions.service.js";
import { reportContentForDraft } from "../dist/resumes/resume-report-content.js";
import { reportVersions } from "../dist/resumes/resume-report-versions.js";
import { getResumeLayout } from "../dist/resume-layouts/layout-catalog.js";
import { layoutDraftSchema } from "../dist/resume-layouts/layout-draft.js";
import { resolveResume } from "@ogma/contracts/resolve-resume";
import { renderResumeLayout } from "../dist/resume-layouts/render-resume-layout.js";
// Deliberate misspellings in free-form instruction fixtures.
// cspell:ignore dont recurrance
const paragraph = (text, marks) => ({
  type: "paragraph",
  content: [{ type: "text", text, ...(marks ? { marks } : {}) }],
});
const document = () =>
  resumeDocumentSchema.parse({
    schemaVersion: 1,
    layoutId: "classic",
    settings: {},
    hidden: [],
    content: {
      contact: {
        firstName: "Alex",
        lastName: "Morgan",
        pronouns: "",
        email: "alex@example.test",
        phone: "",
        address: "",
        website: "",
        github: "",
        linkedin: "",
      },
      targetTitle: "Engineer",
      summary: "Engineer with 3 years of experience. Builds reliable software.",
      experience: [
        {
          id: "work",
          position: "Engineer",
          employer: "Example",
          location: "",
          employmentType: "",
          startDate: "2022-01",
          endDate: "",
          current: true,
          projects: [],
          description: {
            type: "doc",
            content: [
              {
                type: "bulletList",
                content: [
                  {
                    type: "listItem",
                    attrs: { id: "bullet" },
                    content: [
                      paragraph(
                        "Applied modular practices, reducing errors by 20% in new",
                      ),
                      paragraph("features."),
                    ],
                  },
                ],
              },
              {
                type: "bulletList",
                content: [
                  {
                    type: "listItem",
                    attrs: { id: "second" },
                    content: [
                      paragraph("Maintained SQL reports.", [{ type: "bold" }]),
                    ],
                  },
                ],
              },
            ],
          },
        },
      ],
      projects: [],
      education: [],
      volunteering: [],
      publications: [],
      skills: [],
      certifications: [],
      awards: [],
    },
  });
const anchor = {
  section: "experience",
  entryId: "work",
  field: "description",
  excerpt: "reducing errors by 20%",
};
const replacement =
  "Used modular practices to reduce errors by 20% in new features.";

test("imported list-to-paragraph wraps remain complete evidence and rewrite only the joined bullet", () => {
  const source = document();
  const blocks = source.content.experience[0].description.content;
  const list = blocks[0];
  list.content[0].content = [
    paragraph("Upgraded modular features, reducing errors in new"),
  ];
  list.content[0].content[0].content[0].text += " features.";
  blocks.unshift(paragraph("Tech Stack: TypeScript, SQL"));
  const part = reportExcerpts(source.content).find(
    (p) => p.section === "experience",
  );
  const quote = "Upgraded modular features, reducing errors in new features.";
  assert(part.excerpt.includes(quote));
  const [check] = validateSemanticFindings(
    {
      findings: [
        {
          ruleId: "supporting-detail",
          excerptId: part.id,
          quote,
          rating: 4,
          confidence: 0.9,
          observation: "outcome-context-limited",
        },
      ],
    },
    [part],
  );
  assert.equal(check.rating, 4);
  const target = rewriteTarget(source, check.evidence[0]);
  assert(target.before.includes("new features."));
  const next = applyRewrite(
    source,
    target,
    "Refined modular features to reduce errors in new features.",
  );
  assert.deepEqual(
    next.content.experience[0].description.content.at(-1),
    blocks.at(-1),
  );
  assert.deepEqual(next.content.summary, source.content.summary);
});

test("a suggestion expands a fragment to its sentence and changes only that passage across imported wraps", () => {
  const source = document();
  const original = globalThis.structuredClone(source);
  const target = rewriteTarget(source, anchor);
  assert.equal(
    target.before,
    "Applied modular practices, reducing errors by 20% in new\nfeatures.",
  );
  const next = applyRewrite(source, target, replacement);
  assert.deepEqual(source, original);
  assert.equal(next.content.summary, source.content.summary);
  assert.equal(
    next.content.experience[0].description.content[0].content[0].attrs.id,
    "bullet",
  );
  assert.equal(
    next.content.experience[0].description.content[0].content[0].content[0]
      .content[0].text,
    replacement,
  );
  assert.deepEqual(
    next.content.experience[0].description.content[1],
    source.content.experience[0].description.content[1],
  );
  assert.deepEqual(next.hidden, source.hidden);
  const changed = globalThis.structuredClone(source);
  changed.content.experience[0].description.content[0].content[0].content[1].content[0].text =
    "a different feature.";
  assert.throws(() => applyRewrite(changed, target, replacement), /changed/);
});
test("summary edits stay within one sentence; repeated passages are rejected", () => {
  const source = document();
  const target = rewriteTarget(source, {
    section: "summary",
    field: "summary",
    excerpt: "3 years",
  });
  const next = applyRewrite(
    source,
    target,
    "Software engineer with 3 years of experience.",
  );
  assert.equal(
    next.content.summary,
    "Software engineer with 3 years of experience. Builds reliable software.",
  );
  source.content.summary += " Engineer with 3 years of experience.";
  assert.throws(
    () =>
      rewriteTarget(source, {
        section: "summary",
        field: "summary",
        excerpt: "3 years",
      }),
    /repeated/,
  );
});
test("new metrics, removed metrics, invented names and placeholders cannot be applied as supported rewrites", () => {
  assert.doesNotThrow(() =>
    validateRewriteFacts(
      "Reduced errors by 20% using SQL.",
      "",
      "Used SQL to reduce errors by 20%.",
    ),
  );
  for (const after of [
    "Reduced errors by 50% using SQL.",
    "Reduced errors using SQL.",
    "Reduced errors by 20% at Acme.",
    "Reduced errors by 20% for [team size] users.",
  ])
    assert.throws(() =>
      validateRewriteFacts("Reduced errors by 20% using SQL.", "", after),
    );
});
function fixture(
  result = { replacement, question: null },
  duringGeneration = () => {},
  configureDocument = () => {},
  reviewAnchor = anchor,
) {
  const saved = {
    id: "resume",
    title: "Synthetic resume",
    draftRevision: 1,
    document: document(),
    locked: false,
    archived: false,
    updatedAt: new Date().toISOString(),
    templateName: "Classic",
    paper: "A4",
    pageCount: null,
  };
  configureDocument(saved.document);
  const layout = getResumeLayout("classic");
  const snapshot = () => ({
    draft: layoutDraftSchema.parse(resolveResume(saved.document, layout)),
    layout,
    revision: saved.draftRevision,
  });
  const context = reportExcerpts(
    reportContentForDraft(snapshot().draft, layout),
  ).find(
    (item) =>
      item.section === "experience" &&
      item.excerpt.includes(reviewAnchor.excerpt),
  );
  const checkId = `clarity:${context.id}`;
  const report = {
    ...reportVersions,
    draftRevision: 1,
    status: "complete",
    checks: [
      {
        id: checkId,
        source: "ai",
        state: "needs-attention",
        evidence: [reviewAnchor],
      },
    ],
  };
  let calls = 0;
  const checkpoints = [];
  const snapshots = new Map();
  const resumes = {
    get: async () => globalThis.structuredClone(saved),
    getRenderSnapshot: async () => snapshot(),
    save: async (_owner, _resume, revision, title, next) => {
      if (revision !== saved.draftRevision) throw new Error("conflict");
      saved.document = next;
      saved.title = title;
      saved.draftRevision++;
      return globalThis.structuredClone(saved);
    },
  };
  const service = new ResumeSuggestionsService(
    resumes,
    { getRun: async () => globalThis.structuredClone(report) },
    {
      configuration: () => ({ available: true, model: "synthetic" }),
      suggestRewrite: async (input) => {
        calls++;
        duringGeneration(saved);
        return typeof result === "function" ? result(input, calls) : result;
      },
    },
    {
      create: async (...args) => {
        snapshots.set(
          saved.draftRevision,
          globalThis.structuredClone(saved.document),
        );
        checkpoints.push(args);
      },
      firstDocumentSinceReview: async (_owner, _resume, start, end) => {
        for (const [revision, document] of snapshots)
          if (revision >= start && revision < end)
            return { revision, document };
        return null;
      },
    },
  );
  return { saved, report, service, checkId, checkpoints, calls: () => calls };
}
test("preview sends nothing to AI; generation requires its fingerprint and applying creates a checkpoint once", async () => {
  const { service, checkId, saved, checkpoints, calls } = fixture();
  const preview = await service.preview("owner", "resume", "run", checkId);
  assert.equal(calls(), 0);
  assert(!preview.before.includes("\n"));
  await assert.rejects(
    service.generate("owner", "resume", "run", checkId, "a".repeat(64), ""),
  );
  assert.equal(calls(), 0);
  const suggestion = await service.generate(
    "owner",
    "resume",
    "run",
    checkId,
    preview.fingerprint,
    "",
  );
  assert.equal(calls(), 1);
  await assert.rejects(
    service.apply("other-owner", "resume", suggestion.id, 1),
  );
  const result = await service.apply("owner", "resume", suggestion.id, 1);
  assert.equal(result.draftRevision, 2);
  assert.equal(saved.draftRevision, 2);
  assert.equal(checkpoints.length, 1);
  await assert.rejects(service.apply("owner", "resume", suggestion.id, 1));
});

test("a supported rewrite can offer optional details without blocking application", async () => {
  const f = fixture({
    replacement,
    question: "Which recurring defect did this prevent?",
    example: "A repeated validation error. Use this only if true.",
  });
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  const result = await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    "",
  );
  assert.equal(result.replacement, replacement);
  assert(result.example);
  assert(result.question);
  await f.service.apply("owner", "resume", result.id, 1);
  assert.equal(f.saved.draftRevision, 2);
});

test("unverified wording remains a reviewable draft without a repeated provider call", async () => {
  const f = fixture({
    replacement:
      "Led a team of engineers, reducing errors by 20% in new features.",
    question: null,
  });
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  const result = await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    "",
  );
  assert(result.id);
  assert(result.replacement);
  assert.equal(result.outcome, "needs-review");
  assert.equal(result.question, null);
  assert.equal(result.example, null);
  assert.equal(f.calls(), 1);
  assert(result.reviewNote);
  assert.equal(f.saved.draftRevision, 1);
});

test("the modular-practices rewrite improves grammar while keeping the documented claim", () => {
  assert.doesNotThrow(() =>
    validateRewriteFacts(
      "Applied clean architecture and modular coding practices, reducing bug recurrence rate in new features.",
      "",
      "Used clean architecture and modular coding practices to reduce bug recurrence rate in new features.",
    ),
  );
});

test("free-form invention requests return a flagged draft that changes nothing before confirmation", async () => {
  const instruction = "I dont know just made it up for me";
  const invented =
    "Built a new dashboard for warehouse operators, reducing manual updates by 30%.";
  const f = fixture((input) => {
    assert.equal(input.detail, instruction);
    return { replacement: invented, question: null, needsFactReview: true };
  });
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  const result = await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    instruction,
  );
  assert.equal(result.outcome, "needs-review");
  assert.equal(result.replacement, invented);
  assert(result.reviewNote.includes("hypothetical"));
  assert.equal(f.calls(), 1);
  assert.equal(f.saved.draftRevision, 1);
  assert.equal(f.checkpoints.length, 0);
  await f.service.apply("owner", "resume", result.id, 1);
  assert.equal(f.saved.draftRevision, 2);
  assert.equal(f.checkpoints.length, 1);
});

test("source and user-supplied details remain valid with spelling errors and cannot authorize invented metrics", () => {
  const before =
    "Applied modular coding practices, reducing bug recurrence rate in new features.";
  const detail =
    "I separated business logic from controllers for reducing bug recurrance rate.";
  assert.doesNotThrow(() =>
    validateRewriteFacts(before, detail, before + " " + detail),
  );
  assert.throws(() =>
    validateRewriteFacts(before, detail, before + " Reduced bugs by 40%."),
  );
});

test("a revision change during draft generation cannot return an applicable proposal", async () => {
  const f = fixture(
    (_input, calls) => ({
      replacement: calls === 1 ? "Led an invented team." : replacement,
      question: null,
    }),
    (saved) => {
      saved.draftRevision++;
    },
  );
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  await assert.rejects(
    f.service.generate(
      "owner",
      "resume",
      "run",
      f.checkId,
      preview.fingerprint,
      "",
    ),
  );
  assert.equal(f.checkpoints.length, 0);
});

test("rewrite guidance recognizes the existing result and uses context from earlier entry parts", async () => {
  const f = fixture(undefined, undefined, (doc) => {
    doc.content.experience[0].description.content.unshift(
      paragraph(
        "Tech Stack: NestJS, Next.js\n" +
          "Context for the same entry. ".repeat(24),
      ),
    );
  });
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  assert(preview.context.length > 600);
  assert(preview.context.includes("NestJS"));
  assert(preview.context.includes("reducing errors"));
  const guidance = rewriteGuidance(
    "supporting-detail",
    preview.context,
    "Applied clean architecture and modular coding practices, reducing bug recurrence rate in new features.",
  );
  assert(
    guidance.explanation.includes(
      "purpose or result does not need to be repeated",
    ),
  );
  assert(guidance.example.includes("NestJS"));
  assert(!guidance.example.includes("React"));
  assert(guidance.question.includes("Which responsibilities"));
});
test("missing facts produce a question instead of a replacement; locked and stale drafts cannot be changed", async () => {
  const f = fixture({
    replacement: null,
    question: "Which recurring defect did the modular change prevent?",
  });
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  const suggestion = await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    "",
  );
  assert.equal(suggestion.id, null);
  assert(suggestion.question);
  assert.equal(f.saved.draftRevision, 1);
  const g = fixture();
  const p = await g.service.preview("owner", "resume", "run", g.checkId);
  const s = await g.service.generate(
    "owner",
    "resume",
    "run",
    g.checkId,
    p.fingerprint,
    "",
  );
  g.saved.locked = true;
  await assert.rejects(g.service.apply("owner", "resume", s.id, 1));
  g.saved.locked = false;
  g.saved.draftRevision = 2;
  await assert.rejects(g.service.apply("owner", "resume", s.id, 1));
  assert.equal(g.checkpoints.length, 0);
});

test("expired proposals cannot apply, and concurrent apply requests cannot create duplicate checkpoints", async (context) => {
  const f = fixture();
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  const suggestion = await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    "",
  );
  const outcomes = await Promise.allSettled([
    f.service.apply("owner", "resume", suggestion.id, 1),
    f.service.apply("owner", "resume", suggestion.id, 1),
  ]);
  assert.equal(
    outcomes.filter((item) => item.status === "fulfilled").length,
    1,
  );
  assert.equal(f.checkpoints.length, 1);
  const g = fixture();
  const p = await g.service.preview("owner", "resume", "run", g.checkId);
  const s = await g.service.generate(
    "owner",
    "resume",
    "run",
    g.checkId,
    p.fingerprint,
    "",
  );
  const future = Date.now() + 11 * 60_000;
  context.mock.method(Date, "now", () => future);
  await assert.rejects(g.service.apply("owner", "resume", s.id, 1));
  assert.equal(g.checkpoints.length, 0);
});

test("facts cannot enter through lowercase names, sentence starts, swapped metrics or URL suffixes", () => {
  for (const after of ["AWS certified engineer.", "Engineer certified in aws."])
    assert.throws(() => validateRewriteFacts("Engineer.", "", after));
  assert.throws(() =>
    validateRewriteFacts(
      "Reduced latency by 20% and errors by 10%.",
      "",
      "Reduced latency by 10% and errors by 20%.",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Reduced errors by -20%.",
      "",
      "Reduced errors by 20%.",
    ),
  );
  assert.throws(
    () =>
      validateRewriteFacts(
        "See https://example.test/work",
        "other",
        "See https://example.test/work/other",
      ),
    /The suggestion changed a link/,
  );
});

test("rewrite targets respect blank paragraphs and real ordered-list markers", () => {
  const source = document();
  const description = source.content.experience[0].description;
  description.content = [
    paragraph("Unfinished introduction"),
    { type: "paragraph", content: [] },
    paragraph("Built a service."),
  ];
  const target = rewriteTarget(source, {
    ...anchor,
    excerpt: "Built a service.",
  });
  assert.equal(target.before, "Built a service.");
  const edited = applyRewrite(source, target, "Built a reliable service.");
  assert.deepEqual(
    edited.content.experience[0].description.content.slice(0, 2),
    description.content.slice(0, 2),
  );
  description.content = [
    {
      type: "orderedList",
      attrs: { start: 3 },
      content: [
        { type: "listItem", content: [paragraph("Built a service")] },
        { type: "listItem", content: [paragraph("Maintained reports")] },
      ],
    },
  ];
  const excerpts = reportExcerpts(
    reportContentForDraft(
      layoutDraftSchema.parse(
        resolveResume(source, getResumeLayout("classic")),
      ),
      getResumeLayout("classic"),
    ),
  );
  assert(
    excerpts.some((excerpt) => excerpt.excerpt.includes("3. Built a service")),
  );
  const ordered = rewriteTarget(source, {
    ...anchor,
    excerpt: "4. Maintained reports",
  });
  assert.equal(ordered.before, "Maintained reports");
  const result = applyRewrite(source, ordered, "Maintained SQL reports");
  assert.equal(
    result.content.experience[0].description.content[0].content[0].content[0]
      .content[0].text,
    "Built a service",
  );
});

test("proposal cleanup expires text without another request and runs during shutdown", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture();
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  const suggestion = await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    "",
  );
  assert(suggestion.id);
  assert.equal(f.service.pending.size, 1);
  context.mock.timers.tick(10 * 60_000);
  assert.equal(f.service.pending.size, 0);
  await assert.rejects(
    f.service.apply("owner", "resume", suggestion.id, 1),
    (error) => error.getStatus() === 410,
  );
  await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    "",
  );
  f.service.onModuleDestroy();
  assert.equal(f.service.pending.size, 0);
});

test("generation cannot return a proposal for a newly edited or locked resume", async () => {
  for (const change of [
    (saved) => saved.draftRevision++,
    (saved) => {
      saved.locked = true;
    },
  ]) {
    const f = fixture(undefined, change);
    const preview = await f.service.preview(
      "owner",
      "resume",
      "run",
      f.checkId,
    );
    await assert.rejects(
      f.service.generate(
        "owner",
        "resume",
        "run",
        f.checkId,
        preview.fingerprint,
        "",
      ),
    );
    assert.equal(f.service.pending.size, 0);
  }
});

test("list proposals cannot consume following paragraphs or exchange result relationships", () => {
  const source = document();
  const description = source.content.experience[0].description;
  description.content = [
    {
      type: "bulletList",
      content: [{ type: "listItem", content: [paragraph("Built a service")] }],
    },
    paragraph("Independent paragraph."),
  ];
  const target = rewriteTarget(source, {
    ...anchor,
    excerpt: "Built a service",
  });
  assert.equal(target.before, "Built a service");
  assert.throws(() =>
    rewriteTarget(source, {
      ...anchor,
      excerpt: "Built a service Independent paragraph.",
    }),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Increased conversion from trial to paid by 20%.",
      "",
      "Increased conversion from paid to trial by 20%.",
    ),
  );
  assert.doesNotThrow(() =>
    validateRewriteFacts(
      "Increased conversion from trial to paid by 20%.",
      "",
      "Increased conversion from trial to paid by 20%!",
    ),
  );
});

test("negation, Unicode metrics and distinct claim associations survive fact checks", () => {
  assert.throws(() =>
    validateRewriteFacts(
      "Did not lead the migration.",
      "",
      "Did lead the migration.",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Did not lead migration A. Led migration B.",
      "",
      "Led migration A. Did not lead migration B.",
    ),
  );
  assert.doesNotThrow(() =>
    validateRewriteFacts(
      "Did not lead the migration.",
      "",
      "Did not lead the migration!",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Reduced errors by \u0662\u0660\u066a.",
      "",
      "Reduced errors by \u0665\u0660\u066a.",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Reduced errors by \u0662\u0660\u066a.",
      "",
      "Reduced errors.",
    ),
  );
  assert.doesNotThrow(() =>
    validateRewriteFacts(
      "Reduced errors by \u0662\u0660\u066a.",
      "",
      "Reduced errors by \u0662\u0660\u066a!",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Reduced latency by 20%. Reduced errors by 20%.",
      "",
      "Reduced latency by 20%. Reduced latency by 20%.",
    ),
  );
  const source = document();
  assert.throws(() =>
    rewriteTarget(source, {
      section: "summary",
      field: "summary",
      excerpt: source.content.summary,
    }),
  );
});

test("a prose suggestion after a list never absorbs the preceding unfinished bullet", () => {
  const source = document();
  source.content.experience[0].description.content = [
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          attrs: { id: "keep" },
          content: [paragraph("Built a service")],
        },
      ],
    },
    paragraph("Maintained useful reports."),
  ];
  const before = globalThis.structuredClone(
    source.content.experience[0].description.content[0],
  );
  const target = rewriteTarget(source, {
    ...anchor,
    excerpt: "useful reports",
  });
  assert.equal(target.before, "Maintained useful reports.");
  const result = applyRewrite(source, target, "Maintained reports.");
  assert.deepEqual(result.content.experience[0].description.content[0], before);
  assert.equal(
    result.content.experience[0].description.content[1].content[0].text,
    "Maintained reports.",
  );
});

test("metric rewrites preserve direction and action while article changes remain allowed", () => {
  assert.throws(() =>
    validateRewriteFacts(
      "Reduced latency by 20%.",
      "",
      "Improved latency by 20%.",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Increased conversion by 20%.",
      "",
      "Reduced conversion by 20%.",
    ),
  );
  assert.doesNotThrow(() =>
    validateRewriteFacts(
      "Reduced latency by 20%.",
      "",
      "Reduced the latency by 20%.",
    ),
  );
});

test("metric relations and nonnumeric factual roles need support, while wording-only edits pass", () => {
  assert.throws(() =>
    validateRewriteFacts(
      "Reduced latency by 20%.",
      "",
      "Reduced latency to 20%.",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts("Alice mentored Bob.", "", "Bob mentored Alice."),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Maintained a service.",
      "",
      "Built and maintained a service.",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts("Reduced errors.", "", "Improved errors."),
  );
  assert.doesNotThrow(() =>
    validateRewriteFacts("Maintained service.", "", "Maintained the service."),
  );
  assert.doesNotThrow(() =>
    validateRewriteFacts(
      "Maintained a service.",
      "Built the service.",
      "Built and maintained a service.",
    ),
  );
});

test("punctuation-only rewrites retain rendered URL destinations across supported inline marks", () => {
  const source = document();
  source.content.experience[0].description.content = [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Built " },
        {
          type: "text",
          text: "https://example.test/work",
          marks: [{ type: "bold" }],
        },
        { type: "text", text: "." },
      ],
    },
  ];
  const target = rewriteTarget(source, {
    ...anchor,
    excerpt: "Built https://example.test/work.",
  });
  const replacement = "Built https://example.test/work!";
  validateRewriteFacts(target.before, "", replacement);
  const result = resumeDocumentSchema.parse(
    applyRewrite(source, target, replacement),
  );
  assert(
    result.content.experience[0].description.content[0].content.some(
      (node) =>
        node.type === "text" && node.text.includes("https://example.test/work"),
    ),
  );
  const layout = getResumeLayout("classic");
  const html = renderResumeLayout(
    layoutDraftSchema.parse(resolveResume(result, layout)),
    layout,
  );
  assert.match(html, /href="https:\/\/example.test\/work"/);
  assert.match(html, />example.test\/work<\/a>/);
  assert.deepEqual(
    result.content.experience[0].description.content[0].content.find(
      (node) =>
        node.type === "text" && node.text === "https://example.test/work",
    ).marks,
    [{ type: "bold" }],
  );
});

test("claim grouping and conjunctions cannot transfer factual roles across sentences", () => {
  assert.throws(() =>
    validateRewriteFacts(
      "Alice led Bob. Charlie assisted Dana.",
      "",
      "Alice led Bob Charlie. Assisted Dana.",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Built APIs or dashboards.",
      "",
      "Built APIs and dashboards.",
    ),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Built APIs and dashboards.",
      "",
      "Built APIs or dashboards.",
    ),
  );
  assert.doesNotThrow(() =>
    validateRewriteFacts(
      "Built APIs and dashboards.",
      "",
      "Built the APIs and dashboards!",
    ),
  );
});

test("proposals survive generation in another CV and supersede only their own CV", async () => {
  const f = fixture();
  const generate = async (resume) => {
    const p = await f.service.preview("owner", resume, "run", f.checkId);
    return f.service.generate(
      "owner",
      resume,
      "run",
      f.checkId,
      p.fingerprint,
      "",
    );
  };
  const first = await generate("resume-a");
  const other = await generate("resume-b");
  assert(f.service.pending.has(first.id));
  assert(f.service.pending.has(other.id));
  const refreshed = await generate("resume-a");
  assert(!f.service.pending.has(first.id));
  assert(f.service.pending.has(other.id));
  assert(f.service.pending.has(refreshed.id));
  f.service.onModuleDestroy();
});

test("expiry during the source read returns Gone before checkpoints or writes", async (context) => {
  const f = fixture();
  const p = await f.service.preview("owner", "resume", "run", f.checkId);
  const suggestion = await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    p.fingerprint,
    "",
  );
  const originalGet = f.service.resumes.get;
  const future = Date.now() + 11 * 60_000;
  f.service.resumes.get = async () => {
    context.mock.method(Date, "now", () => future);
    return originalGet();
  };
  await assert.rejects(
    f.service.apply("owner", "resume", suggestion.id, 1),
    (error) => error.getStatus() === 410,
  );
  assert.equal(f.checkpoints.length, 0);
  assert.equal(f.saved.draftRevision, 1);
  f.service.onModuleDestroy();
});

test("a scoring-engine update does not block drafts for an unchanged current source", async () => {
  const f = fixture();
  f.report.engineVersion = "older-scoring-engine";
  f.report.rendererVersion = "older-renderer";
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  const draft = await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    "",
  );
  assert.equal(draft.replacement, replacement);
  f.saved.draftRevision++;
  assert.equal(
    (await f.service.preview("owner", "resume", "run", f.checkId)).status,
    "changed",
  );
});

test("one report can fix consecutive bullets, preserving updated text and rejecting obsolete evidence", async () => {
  const firstReplacement =
    "Developed modular practices to reduce errors by 20% in new features.";
  const seenOpeners = [];
  const f = fixture(({ before, otherOpeningVerbs }) => {
    seenOpeners.push(otherOpeningVerbs);
    return {
      replacement: before.includes("SQL")
        ? "Maintained monthly SQL reports."
        : firstReplacement,
      question: null,
    };
  });
  const secondId =
    "clarity:" +
    reportExcerpts(f.saved.document.content).find((part) =>
      part.excerpt.includes("Maintained SQL"),
    ).id;
  f.report.checks.push({
    ...f.report.checks[0],
    id: secondId,
    evidence: [{ ...anchor, excerpt: "Maintained SQL reports." }],
  });
  async function fix(id) {
    const source = await f.service.preview("owner", "resume", "run", id);
    const draft = await f.service.generate(
      "owner",
      "resume",
      "run",
      id,
      source.fingerprint,
      "",
    );
    await f.service.apply("owner", "resume", draft.id, source.expectedRevision);
  }
  await fix(f.checkId);
  assert.deepEqual(
    await f.service.preview("owner", "resume", "run", f.checkId),
    { status: "changed", currentText: firstReplacement },
  );
  await fix(secondId);
  assert.deepEqual(seenOpeners, [["maintained"], ["developed"]]);
  assert.equal(f.saved.draftRevision, 3);
  assert.equal(f.calls(), 2);
  assert.equal(
    (await f.service.preview("owner", "resume", "run", f.checkId)).currentText,
    firstReplacement,
  );
  assert.equal(
    (await f.service.preview("owner", "resume", "run", secondId)).currentText,
    "Maintained monthly SQL reports.",
  );
  await assert.rejects(
    f.service.generate("owner", "resume", "run", f.checkId, "obsolete", ""),
  );
  assert.equal(f.calls(), 2);
  f.service.onModuleDestroy();
});

test("an unrelated save before the first fix still leaves a durable comparison", async () => {
  const f = fixture(undefined, undefined, undefined, {
    ...anchor,
    excerpt: "\u2022 Maintained SQL reports.",
  });
  f.saved.draftRevision++;
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  const draft = await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    "",
  );
  await f.service.apply("owner", "resume", draft.id, 2);
  assert.equal(
    (await f.service.preview("owner", "resume", "run", f.checkId)).currentText,
    replacement,
  );
  f.service.onModuleDestroy();
});

test("refinement uses the displayed draft and preserves it when AI asks a question", async () => {
  const f = fixture((input, calls) => {
    if (calls === 1) return { replacement, question: "Which tools?" };
    assert.equal(input.previousQuestion, "Which tools?");
    assert.equal(input.previousDraft, replacement);
    return { replacement: null, question: "Which reports?" };
  });
  const { fingerprint } = await f.service.preview(
    "owner",
    "resume",
    "run",
    f.checkId,
  );
  const generate = (id) =>
    f.service.generate(
      "owner",
      "resume",
      "run",
      f.checkId,
      fingerprint,
      "Make it shorter",
      id,
    );
  const first = await generate();
  const question = await generate(first.id);
  assert.equal(question.question, "Which reports?");
  await assert.rejects(generate("missing"));
  assert.equal(f.calls(), 2);
  await f.service.apply("owner", "resume", first.id, 1);
  assert.equal(f.saved.draftRevision, 2);
  f.service.onModuleDestroy();
});

test("project metadata has the same spacing after list and imported paragraph bullets", () => {
  const bullet = "Built a stock report.";
  const list = {
    type: "bulletList",
    content: [{ type: "listItem", content: [paragraph(bullet)] }],
  };
  const metadata = [paragraph("Tech: SQL"), paragraph("Link: example.test")];
  const source = document();
  for (const blocks of [
    [list, ...metadata],
    [list, paragraph(""), ...metadata],
    [paragraph("\u2022 " + bullet), ...metadata],
  ]) {
    source.content.projects = [
      {
        id: "example",
        name: "Example",
        description: { type: "doc", content: blocks },
      },
    ];
    const parts = reportExcerpts(source.content).filter(
      (part) => part.section === "projects",
    );
    assert.equal(parts.length, 1);
    assert.equal(
      parts[0].context,
      "\u2022 Built a stock report.\n\nTech: SQL\nLink: example.test",
    );
  }
});

test("one suggestion receives all remaining findings on its own bullet", async () => {
  let input;
  const f = fixture((request) => {
    input = request;
    return { replacement, question: null };
  });
  const original = f.report.checks[0];
  f.report.checks.push(
    {
      ...original,
      id: "supporting-detail:excerpt-2",
      rating: 3,
      label: "Supporting detail",
      reviewerNote: "Describe the result.",
    },
    {
      ...original,
      id: "ownership:excerpt-3",
      rating: 3,
      evidence: [{ ...anchor, excerpt: "Maintained SQL reports." }],
      reviewerNote: "Unrelated issue.",
    },
  );
  const preview = await f.service.preview("owner", "resume", "run", f.checkId);
  await f.service.generate(
    "owner",
    "resume",
    "run",
    f.checkId,
    preview.fingerprint,
    "",
  );
  assert.deepEqual(input.relatedFindings, [
    "Supporting detail Describe the result.",
  ]);
  f.service.onModuleDestroy();
});
test("opening verb edits preserve the remaining text and apply in one revision", async () => {
  const f = fixture(undefined, undefined, (doc) => {
    const list = doc.content.experience[0].description.content[0];
    for (const [index, noun] of [
      "stock reports",
      "sales dashboards",
      "support tools",
    ].entries()) {
      list.content.push({
        type: "listItem",
        attrs: { id: "extra-" + index },
        content: [paragraph("Built " + noun + ".")],
      });
    }
  });
  const { repeatedOpeningTips } =
    await import("../dist/resumes/resume-report-rules.js");
  const [tip] = repeatedOpeningTips(reportExcerpts(f.saved.document.content));
  f.report.checks.push(tip);
  let calls = 0;
  f.service.ai.suggestOpeningVerbs = async (passages) => {
    calls++;
    assert.deepEqual(
      passages,
      tip.evidence.map((anchor) => anchor.excerpt),
    );
    return ["Created", "Developed", "invent a metric"];
  };
  const draft = await f.service.openingVerbs(
    "owner",
    "resume",
    "run",
    tip.id,
    1,
  );
  assert.deepEqual(
    draft.changes.map((x) => x.after),
    ["Created stock reports.", "Developed sales dashboards."],
  );
  assert.equal(f.saved.draftRevision, 1);
  await assert.rejects(f.service.apply("owner", "resume", draft.id, 2));
  await f.service.apply("owner", "resume", draft.id, 1);
  assert.equal(f.checkpoints.length, 1);
  assert.equal(f.saved.draftRevision, 2);
  const text = reportExcerpts(f.saved.document.content)
    .map((x) => x.excerpt)
    .join(" ");
  for (const phrase of [
    "Created stock reports.",
    "Developed sales dashboards.",
    "Built support tools.",
  ])
    assert(text.includes(phrase));
  const again = await f.service.openingVerbs(
    "owner",
    "resume",
    "run",
    tip.id,
    2,
  );
  assert.equal(again.id, null);
  assert.equal(calls, 1);
});

test("every verb group retains an original across entry types and group sizes", async (t) => {
  for (const { verb, proposed, kept } of [
    {
      verb: "Built",
      proposed: ["Developed", "Created", "Built"],
      kept: [2],
    },
    {
      verb: "Implemented",
      proposed: ["Created", "Built", "Implemented", "Developed"],
      kept: [2],
    },
    {
      verb: "Developed",
      proposed: ["Developed", "Created", "Developed"],
      kept: [0, 2],
    },
    {
      verb: "Tested",
      proposed: ["Verified", "Verified", "Validated", "Tested"],
      kept: [1, 3],
    },
  ])
    await t.test(verb, async () => {
      const f = fixture(undefined, undefined, (doc) => {
        doc.content.projects = proposed.map((_, i) => ({
          id: "project-" + i,
          name: "Project " + i,
          organization: "",
          startDate: "",
          endDate: "",
          description: {
            type: "doc",
            content: [paragraph(verb + " project feature " + i + ".")],
          },
        }));
      });
      try {
        const { repeatedOpeningTips } =
          await import("../dist/resumes/resume-report-rules.js");
        const [tip] = repeatedOpeningTips(
          reportExcerpts(f.saved.document.content),
        );
        f.report.checks.push(tip);
        f.service.ai.suggestOpeningVerbs = async () => proposed;
        const draft = await f.service.openingVerbs(
          "owner",
          "resume",
          "run",
          tip.id,
          1,
        );
        assert.equal(draft.changes.length, proposed.length - kept.length);
        await f.service.apply("owner", "resume", draft.id, 1);
        for (const [i, entry] of f.saved.document.content.projects.entries()) {
          assert.equal(
            entry.description.content[0].content[0].text,
            (kept.includes(i) ? verb : proposed[i]) +
              " project feature " +
              i +
              ".",
          );
        }
      } finally {
        f.service.onModuleDestroy();
      }
    });
});

test("separate paragraphs cannot become a single rewrite and metric relations remain facts", () => {
  const doc = document();
  doc.content.experience[0].description.content = [
    paragraph("Built stock reports"),
    paragraph("Migrated payroll data."),
  ];
  const parts = reportExcerpts(doc.content).filter(
    (part) => part.section === "experience",
  );
  assert.equal(parts.length, 2);
  assert.throws(() =>
    rewriteTarget(doc, {
      ...anchor,
      excerpt: "Built stock reports Migrated payroll data.",
    }),
  );
  assert.throws(() =>
    validateRewriteFacts(
      "Increased adoption by 10%.",
      "",
      "Increased adoption to 10%.",
    ),
  );
  assert.doesNotThrow(() =>
    validateRewriteFacts(
      "Increased adoption by 10%.",
      "",
      "Increased adoption by 10%!",
    ),
  );
  assert.doesNotThrow(() =>
    validateRewriteFacts("Five users tested it.", "", "5 users tested it."),
  );
});
test("rewrites preserve unchanged marked spans between edits and boundary insertions", () => {
  const doc = document();
  doc.content.experience[0].description.content = [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Built " },
        { type: "text", text: "Acme", marks: [{ type: "bold" }] },
        { type: "text", text: " reports quickly." },
      ],
    },
  ];
  const target = rewriteTarget(doc, {
    ...anchor,
    excerpt: "Built Acme reports quickly.",
  });
  const changed = applyRewrite(
    doc,
    target,
    "Created Acme reports efficiently.",
  );
  const runs = changed.content.experience[0].description.content[0].content;
  assert.equal(runs.find((run) => run.marks?.length)?.text, "Acme");
  const appended = applyRewrite(
    doc,
    target,
    "Built Acme and Beta reports quickly.",
  );
  assert.equal(
    appended.content.experience[0].description.content[0].content.find(
      (run) => run.marks?.length,
    )?.text,
    "Acme",
  );
});

test("an unchanged stable bullet stays editable after another bullet duplicates its text", async () => {
  const f = fixture(({ before }) => ({
    replacement: before.includes("SQL")
      ? "Maintained monthly SQL reports."
      : replacement,
    question: null,
  }));
  try {
    const second = reportExcerpts(f.saved.document.content).find((part) =>
      part.excerpt.includes("Maintained SQL"),
    );
    const id = "clarity:" + second.id;
    f.report.checks.push({
      ...f.report.checks[0],
      id,
      evidence: [{ ...anchor, excerpt: "Maintained SQL reports." }],
    });
    const first = await f.service.preview("owner", "resume", "run", f.checkId);
    const draft = await f.service.generate(
      "owner",
      "resume",
      "run",
      f.checkId,
      first.fingerprint,
      "",
    );
    await f.service.apply("owner", "resume", draft.id, 1);
    f.saved.document.content.experience[0].description.content.unshift({
      type: "bulletList",
      content: [
        {
          type: "listItem",
          attrs: { id: "duplicate" },
          content: [paragraph("Maintained SQL reports.")],
        },
      ],
    });
    const next = await f.service.preview("owner", "resume", "run", id);
    assert(!("status" in next));
    const proposal = await f.service.generate(
      "owner",
      "resume",
      "run",
      id,
      next.fingerprint,
      "",
    );
    await f.service.apply("owner", "resume", proposal.id, 2);
    const blocks = f.saved.document.content.experience[0].description.content;
    assert.equal(
      blocks[0].content[0].content[0].content[0].text,
      "Maintained SQL reports.",
    );
    assert.equal(
      blocks.at(-1).content[0].content[0].content[0].text,
      "Maintained monthly SQL reports.",
    );
  } finally {
    f.service.onModuleDestroy();
  }
});
test("a proposal invalidated while checkpoint creation waits cannot save", async () => {
  const f = fixture();
  try {
    const preview = await f.service.preview(
      "owner",
      "resume",
      "run",
      f.checkId,
    );
    const draft = await f.service.generate(
      "owner",
      "resume",
      "run",
      f.checkId,
      preview.fingerprint,
      "",
    );
    const create = f.service.checkpoints.create;
    f.service.checkpoints.create = async (...args) => {
      await create(...args);
      f.service.pending.get(draft.id).expiresAt = 0;
    };
    await assert.rejects(
      f.service.apply("owner", "resume", draft.id, 1),
      /expired/i,
    );
    assert.equal(f.saved.draftRevision, 1);
    assert.equal(f.checkpoints.length, 1);
  } finally {
    f.service.onModuleDestroy();
  }
});
