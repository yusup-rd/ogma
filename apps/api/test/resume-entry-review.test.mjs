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
  const rendered = resumeFlowBlocks(blocks);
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
  cv.experience[0].description.content = [
    bullet("Built reusable modules for new", 0),
    p("features."),
    bullet("Maintained stock reports.", 1),
  ];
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
