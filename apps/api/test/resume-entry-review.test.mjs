import {
  rewriteTarget,
  applyRewrite,
} from "../dist/resumes/ai/resume-rewrite-target.js";
// cspell:ignore multiword
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreReport } from "@ogma/contracts/resume-report";
import { reportExcerpts } from "../dist/resumes/ai/resume-ai-excerpts.js";
import { planReviewBatches } from "../dist/resumes/ai/resume-ai-batches.js";
import { reviewResponse } from "../dist/resumes/ai/resume-ai-response.js";
import { validateSemanticFindings } from "../dist/resumes/ai/resume-ai-findings.js";
import {
  resumeFlowBlocks,
  resolveResume,
  bulletKey,
} from "@ogma/contracts/resolve-resume";
import { getResumeLayout } from "../dist/resume-layouts/layout-catalog.js";
import { linkedTextParts } from "../dist/resume-layouts/resume-links.js";
import {
  repeatedOpeningTips,
  structureDiagnostics,
} from "../dist/resumes/resume-report-rules.js";

const p = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const bullet = (text, index) => ({
  type: "bulletList",
  content: [
    { type: "listItem", attrs: { id: `bullet-${index}` }, content: [p(text)] },
  ],
});
const content = (count = 5, entries = 1) => ({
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
  experience: Array.from({ length: entries }, (_, entry) => ({
    id: `work-${entry}`,
    position: "Engineer",
    employer: `Example ${entry}`,
    description: {
      type: "doc",
      content: [
        p("Tech Stack: TypeScript, SQL"),
        ...Array.from({ length: count }, (_, index) =>
          bullet(`Built report ${index + 1} for operations staff.`, index),
        ),
      ],
    },
  })),
  education: [],
  projects: [],
  volunteering: [],
  publications: [],
  skills: [],
  certifications: [],
  awards: [],
});
const valuesFor = (excerpts) =>
  Object.fromEntries(
    excerpts.flatMap((excerpt) =>
      ["supporting-detail", "ownership", "clarity"].map((rule) => [
        `${rule}:${excerpt.id}`,
        {
          confidence: 0.95,
          assessment:
            {
              "supporting-detail": "specific-evidence",
              ownership: "clear-contribution",
              clarity: "clear-language",
            }[rule] + ":5",
          reviewerNote: null,
        },
      ]),
    ),
  );

test("review context separates writing from grouped metadata and retains list labels", () => {
  const cv = content(1);
  cv.experience[0].description.content = [
    p("Tools:"),
    {
      type: "bulletList",
      content: [
        ...bullet("TypeScript", 0).content,
        ...bullet("SQL", 1).content,
      ],
    },
    p("Built reports for operations staff."),
    p("Maintained the reporting service."),
    p("Tech: TypeScript, SQL"),
    p("Link: example.test"),
  ];
  const units = reportExcerpts(cv);
  assert.deepEqual(
    units.map((unit) => unit.excerpt),
    [
      "Built reports for operations staff.",
      "Maintained the reporting service.",
    ],
  );
  assert.equal(
    units[0].context,
    "Tools:\n• TypeScript\n• SQL\n\nBuilt reports for operations staff.\n\nMaintained the reporting service.\n\nTech: TypeScript, SQL\nLink: example.test",
  );
});

test("project metadata starts after a blank line following the last bullet", () => {
  const cv = content(2);
  cv.experience[0].description.content.push(
    p("Tech: TypeScript, SQL"),
    p("Link: example.test"),
  );
  assert.match(
    reportExcerpts(cv)[0].context,
    /• Built report 2 for operations staff\.\n\nTech: TypeScript, SQL\nLink: example\.test$/u,
  );
});

test("multiword tools retain labeled scope until an accomplishment or blank line", () => {
  for (const type of ["bulletList", "orderedList"]) {
    const cv = content(1);
    cv.experience[0].description.content = [
      p("Tools:"),
      {
        type,
        content: [
          "SQL",
          "Visual Studio Code",
          "GitHub Actions",
          "TypeScript",
          "Automated report delivery",
          "Built reports for operations staff",
          "Docker",
        ].flatMap((text, index) => bullet(text, index).content),
      },
      p("Tools:"),
      { type, content: bullet("Visual Studio Code", 6).content },
      p(""),
      { type, content: bullet("Independent project", 7).content },
    ];
    const marker = (number) => (type === "orderedList" ? `${number}.` : "•");
    assert.deepEqual(
      reportExcerpts(cv).map((unit) => unit.excerpt),
      [
        `${marker(5)} Automated report delivery`,
        `${marker(6)} Built reports for operations staff`,
        `${marker(7)} Docker`,
        `${marker(1)} Independent project`,
      ],
    );
  }
});

test("each complete bullet has its own target while consent retains the entry context once", () => {
  const cv = content();
  const long =
    "Developed " + "reliable modules ".repeat(55) + "for operations staff. 🙂";
  cv.experience[0].description.content[1] = bullet(long, 0);
  const units = reportExcerpts(cv);
  assert.equal(units.length, 5);
  assert.equal(units[0].excerpt, `• ${long}`);
  assert(units[0].excerpt.length > 600);
  assert.equal(units.filter((unit) => unit.context).length, 1);
  assert(units[0].context.includes("Tech Stack"));
  assert(units[0].context.includes("Built report 5"));
  assert(
    units.every(
      (unit) =>
        !unit.partialStart && !unit.partialEnd && !unit.label.includes("Part "),
    ),
  );
});

test("normal entries stay together and oversized target sets retain whole context in each response batch", () => {
  const normal = reportExcerpts(content(5, 2));
  const normalBatches = planReviewBatches(normal);
  assert.equal(normalBatches.length, 2);
  assert(
    normalBatches.every(
      (batch) => new Set(batch.map((unit) => unit.entryId)).size === 1,
    ),
  );
  const large = reportExcerpts(content(13));
  const batches = planReviewBatches(large);
  assert.deepEqual(
    batches.map((batch) => batch.length),
    [6, 6, 1],
  );
  assert.deepEqual(
    batches.flat().map((unit) => unit.id),
    large.map((unit) => unit.id),
  );
  for (const batch of batches) {
    const request = reviewResponse(batch);
    assert.equal(request.input.filter((unit) => unit.context).length, 1);
    assert.equal(request.input[0].context, large[0].context);
    assert.equal(
      Object.keys(request.schema.shape.findings.shape).length,
      batch.length * 3,
    );
  }
});

test("all criteria assess every bullet in source order and one weak bullet is one fifth of its criterion", () => {
  const units = reportExcerpts(content());
  const response = reviewResponse(units);
  const values = valuesFor(units);
  values[`supporting-detail:${units[4].id}`] = {
    confidence: 0.95,
    assessment: "outcome-context-limited:3",
    reviewerNote: "Clarify this target's observed impact.",
  };
  const checks = validateSemanticFindings(
    response.findings({
      findings: Object.fromEntries(Object.entries(values).reverse()),
    }),
    units,
  );
  assert.equal(checks.length, 15);
  assert.deepEqual(
    checks
      .filter((check) => check.id.startsWith("supporting-detail:"))
      .map((check) => check.evidence[0].excerpt),
    units.map((unit) => unit.excerpt),
  );
  assert(
    checks.every(
      (check) => check.entryLabel && check.unitLabel && check.reviewUnitId,
    ),
  );
  assert.equal(
    scoreReport(checks).categories.find(
      (category) => category.id === "evidence",
    ).score,
    95,
  );
  assert.equal(checks.filter((check) => check.rating === 3).length, 1);
});

test("source-bound response slots cannot substitute another bullet as evidence", () => {
  const units = reportExcerpts(content(2));
  const values = valuesFor(units);
  values[`supporting-detail:${units[0].id}`].quote = units[1].excerpt;
  const normalized = reviewResponse(units).findings({ findings: values });
  assert.equal(normalized.findings[0].quote, units[0].excerpt);
});

test("render flow joins imported continuations while preserving inline marks, IDs, gaps and source data", () => {
  const blocks = [
    bullet("Created reusable components for new", 0),
    p("client features."),
    bullet("Awarded a certificate for organizing UNIVERSITY", 1),
    p("International Arts Night 2024 (IAN2024)"),
  ];
  blocks[1].content[0].marks = [{ type: "bold" }];
  const original = JSON.stringify(blocks);
  const rendered = resumeFlowBlocks(blocks, true);
  assert.equal(rendered.length, 2);
  assert.equal(rendered[0].content[0].attrs.id, "bullet-0");
  assert(
    rendered[0].content[0].content[0].content.some(
      (node) => node.marks?.[0].type === "bold",
    ),
  );
  assert.equal(JSON.stringify(blocks), original);
  assert.equal(resumeFlowBlocks([blocks[0], p(""), blocks[1]]).length, 3);
});

test("displayed root links omit redundant slashes without changing destinations or meaningful path slashes", () => {
  const root = linkedTextParts("Link: https://project.example/").find(
    (part) => part.href,
  );
  assert.equal(root.text, "project.example");
  assert.equal(root.href, "https://project.example/");
  const path = linkedTextParts("Link: https://project.example/docs/").find(
    (part) => part.href,
  );
  assert.equal(path.text, "project.example/docs/");
  assert.equal(path.href, "https://project.example/docs/");
});

test("repeated stack labels are context, while duplicated accomplishment bullets still count", () => {
  const cv = content(2, 2);
  cv.experience[1].description.content[1] = bullet(
    "Built a different report.",
    0,
  );
  cv.experience[1].description.content[2] = bullet(
    "Maintained independent imports.",
    1,
  );
  assert.equal(
    structureDiagnostics(cv).find((check) => check.id === "repetition").rating,
    5,
  );
  cv.experience[1].description.content[1] =
    cv.experience[0].description.content[1];
  assert(
    structureDiagnostics(cv).find((check) => check.id === "repetition").rating <
      5,
  );
});

test("hiding an imported bullet also hides its continuation without changing the saved source", () => {
  const cv = content(1);
  cv.experience[0].description.content = resumeFlowBlocks(
    [
      bullet("Built reusable modules for new", 0),
      p("features."),
      bullet("Maintained stock reports.", 1),
    ],
    true,
  );
  const original = JSON.stringify(cv);
  const resolved = resolveResume(
    {
      schemaVersion: 1,
      layoutId: "classic",
      content: cv,
      settings: {},
      hiddenKeyVersion: 2,
      hidden: [bulletKey("work-0", "bullet-0")],
    },
    getResumeLayout("classic"),
  );
  const selected = reportExcerpts(resolved.content).filter(
    (unit) => unit.section === "experience",
  );
  assert.equal(selected.length, 1);
  assert(selected[0].excerpt.includes("Maintained stock reports"));
  assert(!JSON.stringify(resolved.content).includes("features."));
  assert.equal(JSON.stringify(cv), original);
  const empty = resumeFlowBlocks([
    bullet("", 0),
    p("an independent paragraph."),
  ]);
  assert.equal(empty.length, 2);
});

test("repeated opening verbs produce a tip outside the score across entries", () => {
  const cv = content(2);
  cv.projects = [
    {
      id: "sample",
      name: "Example",
      description: {
        type: "doc",
        content: [
          bullet("Built a dashboard.", 0),
          bullet("Built a dashboard.", 1),
        ],
      },
    },
  ];
  cv.summary = "Built our team.";
  const tips = repeatedOpeningTips(reportExcerpts(cv));
  assert.equal(tips.length, 1);
  assert.equal(tips[0].evidence.length, 3);
  assert.equal(tips[0].evidence[2].section, "projects");
  const checks = structureDiagnostics(cv);
  assert.deepEqual(scoreReport([...checks, ...tips]), scoreReport(checks));
  cv.projects = [];
  assert.deepEqual(repeatedOpeningTips(reportExcerpts(cv)), []);
});

test("authored paragraphs survive hidden preceding lists and imported joins honor inline limits", () => {
  const cv = content(1);
  cv.experience[0].description.content = [
    bullet("Built internal tools", 0),
    p("iOS experience is detailed below."),
  ];
  const resolved = resolveResume(
    {
      schemaVersion: 1,
      layoutId: "classic",
      content: cv,
      settings: {},
      hiddenKeyVersion: 2,
      hidden: [bulletKey("work-0", "bullet-0")],
    },
    getResumeLayout("classic"),
  );
  assert(JSON.stringify(resolved.content).includes("iOS experience"));
  for (const count of [498, 499]) {
    const first = bullet("for", 0);
    first.content[0].content[0].content = Array.from({ length: count }, () => ({
      type: "text",
      text: "for ",
    }));
    const blocks = resumeFlowBlocks([first, p("new features")], true);
    assert.equal(blocks.length, count === 498 ? 1 : 2);
    assert(blocks[0].content[0].content[0].content.length <= 500);
  }
});

test("oversized passages are bounded before consent and retain partial markers", () => {
  const cv = content(1);
  const text = "Built tools for staff. ".repeat(1600);
  cv.experience[0].description.content = [p(text)];
  const parts = reportExcerpts(cv).filter(
    (part) => part.section === "experience",
  );
  assert(parts.length > 1);
  assert(parts.every((part) => part.excerpt.length <= 32000));
  assert.equal(parts[0].partialEnd, true);
  assert.equal(parts[1].partialStart, true);
});

test("rewrites retain repeated marked text outside the changed range", () => {
  const source = { content: content() };
  source.content.experience[0].description.content = [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "SQL", marks: [{ type: "bold" }] },
        {
          type: "text",
          text: " reports used SQL and improved SQL workflows with ",
        },
        { type: "text", text: "SQL", marks: [{ type: "italic" }] },
      ],
    },
  ];
  const target = rewriteTarget(source, {
    section: "experience",
    entryId: "work-0",
    field: "description",
    excerpt: "SQL reports used SQL and improved SQL workflows with SQL",
  });
  const result = applyRewrite(
    source,
    target,
    "SQL reports used SQL and simplified SQL workflows with SQL",
  );
  const nodes = result.content.experience[0].description.content[0].content;
  assert.equal(
    nodes.map((node) => node.text).join(""),
    "SQL reports used SQL and simplified SQL workflows with SQL",
  );
  assert.deepEqual(nodes[0].marks, [{ type: "bold" }]);
  assert.deepEqual(nodes.at(-1).marks, [{ type: "italic" }]);
});

test("marked text inside a changed range still requires an unambiguous mapping", () => {
  const source = { content: content() };
  source.content.experience[0].description.content = [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Built " },
        { type: "text", text: "SQL", marks: [{ type: "bold" }] },
        { type: "text", text: " reports." },
      ],
    },
  ];
  const target = rewriteTarget(source, {
    section: "experience",
    entryId: "work-0",
    field: "description",
    excerpt: "Built SQL reports.",
  });
  assert.throws(
    () => applyRewrite(source, target, "Created SQL and SQL dashboards."),
    /preserve the inline link safely/u,
  );
  const result = applyRewrite(source, target, "Created SQL dashboards.");
  const nodes = result.content.experience[0].description.content[0].content;
  assert.equal(
    nodes.map((node) => node.text).join(""),
    "Created SQL dashboards.",
  );
  assert.deepEqual(nodes.find((node) => node.text === "SQL").marks, [
    { type: "bold" },
  ]);
});
