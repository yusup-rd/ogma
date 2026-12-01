import { test } from "node:test";
import assert from "node:assert/strict";
import { validateSemanticFindings } from "../dist/resumes/ai/resume-analysis-ai.service.js";
const findings = (
  excerpt,
  ruleId,
  observation,
  quote = excerpt.excerpt,
  rating = 3,
) => ({
  ruleId,
  excerptId: excerpt.id,
  observation,
  quote,
  rating,
  confidence: 0.9,
});
test("summary and education cannot receive work ownership or action penalties even if AI returns them", () => {
  for (const section of ["summary", "education", "publications"]) {
    const excerpt = {
      id: "one",
      section,
      field: section === "summary" ? "summary" : "description",
      excerpt: "Experienced engineer with a computing degree.",
    };
    const checks = validateSemanticFindings(
      {
        findings: [
          findings(excerpt, "supporting-detail", "outcome-context-limited"),
          findings(excerpt, "ownership", "scope-limited"),
          findings(excerpt, "clarity", "clear-language", excerpt.excerpt, 5),
        ],
      },
      [excerpt],
    );
    assert.equal(checks.length, 1);
    assert(checks[0].id.startsWith("clarity:"));
    assert.equal(checks[0].state, "good");
  }
});
test("a result fragment cannot support a negative finding about a complete action", () => {
  const excerpt = {
    id: "one",
    section: "experience",
    field: "description",
    excerpt:
      "• Applied modular coding practices, reducing recurring defects in new features.",
  };
  for (const [rule, observation] of [
    ["supporting-detail", "action-unclear"],
    ["clarity", "wording-vague"],
    ["ownership", "scope-limited"],
  ]) {
    const checks = validateSemanticFindings(
      {
        findings: [
          findings(
            excerpt,
            rule,
            observation,
            "reducing recurring defects in new features",
            2,
          ),
        ],
      },
      [excerpt],
    );
    const check = checks.find((item) => item.id.startsWith(rule + ":"));
    assert.equal(check.rating, null);
    assert.equal(check.state, "not-assessed");
  }
});
test("a complete project accomplishment can receive credit without metrics", () => {
  const excerpt = {
    id: "one",
    section: "projects",
    field: "description",
    excerpt:
      "Built a social platform with posts, uploads and private messaging using TypeScript.",
  };
  const checks = validateSemanticFindings(
    {
      findings: [
        findings(
          excerpt,
          "supporting-detail",
          "specific-evidence",
          excerpt.excerpt,
          5,
        ),
      ],
    },
    [excerpt],
  );
  assert.equal(checks[0].rating, 5);
  assert.equal(checks[0].state, "good");
});

test("four points is an actionable supported gap, never a perfect good result", () => {
  const excerpt = {
    id: "one",
    section: "projects",
    field: "description",
    excerpt: "Built an application with a vague purpose.",
  };
  const check = validateSemanticFindings(
    {
      findings: [
        findings(
          excerpt,
          "supporting-detail",
          "outcome-context-limited",
          excerpt.excerpt,
          4,
        ),
      ],
    },
    [excerpt],
  )[0];
  assert.equal(check.rating, 4);
  assert.equal(check.state, "needs-attention");
  const inconsistent = validateSemanticFindings(
    {
      findings: [
        findings(
          excerpt,
          "supporting-detail",
          "specific-evidence",
          excerpt.excerpt,
          4,
        ),
      ],
    },
    [excerpt],
  )[0];
  assert.equal(inconsistent.rating, null);
});

test("a complete bullet before a technology label remains eligible for a gap", () => {
  const excerpt = {
    id: "one",
    section: "projects",
    field: "description",
    excerpt:
      "• Built a service for customers\nTech: TypeScript\nLink: https://example.test",
  };
  const checks = validateSemanticFindings(
    {
      findings: [
        findings(
          excerpt,
          "supporting-detail",
          "outcome-context-limited",
          "Built a service for customers",
          4,
        ),
      ],
    },
    [excerpt],
  );
  assert.equal(
    checks.find((check) => check.id.startsWith("supporting-detail:")).rating,
    4,
  );
});

test("split continuation fragments cannot support penalties but later complete sentences can", () => {
  const excerpt = {
    id: "one",
    section: "experience",
    field: "description",
    excerpt: "for reliable customer systems. Maintained reports.",
    partialStart: true,
  };
  const check = (quote) =>
    validateSemanticFindings(
      {
        findings: [
          findings(
            excerpt,
            "supporting-detail",
            "outcome-context-limited",
            quote,
            4,
          ),
        ],
      },
      [excerpt],
    ).find((item) => item.id.startsWith("supporting-detail:"));
  assert.equal(check("for reliable customer systems.").rating, null);
  assert.equal(check("Maintained reports.").rating, 4);
  const truncated = {
    ...excerpt,
    excerpt: "Built useful reports. Developed tools for",
    partialStart: false,
    partialEnd: true,
  };
  const result = (quote) =>
    validateSemanticFindings(
      {
        findings: [
          findings(
            truncated,
            "supporting-detail",
            "outcome-context-limited",
            quote,
            4,
          ),
        ],
      },
      [truncated],
    ).find((item) => item.id.startsWith("supporting-detail:"));
  assert.equal(result("Developed tools for").rating, null);
  assert.equal(result("Built useful reports.").rating, 4);
});

test("prose evidence cannot approve rewriting several sentences; a single bullet may contain sentences", () => {
  const excerpt = {
    id: "one",
    section: "experience",
    field: "description",
    excerpt: "Built tools. Maintained reports.",
  };
  const check = (item) =>
    validateSemanticFindings(
      {
        findings: [findings(item, "clarity", "wording-vague", item.excerpt, 4)],
      },
      [item],
    ).find((result) => result.id.startsWith("clarity:"));
  assert.equal(check(excerpt).rating, null);
  assert.equal(
    check({ ...excerpt, excerpt: "• " + excerpt.excerpt }).rating,
    4,
  );
});

test("technology and link labels cannot be penalized as accomplishments", () => {
  for (const label of [
    "Tech: SQL",
    "Tech Stack: TypeScript",
    "Tools: SQL",
    "Link: https://example.test",
  ]) {
    const excerpt = {
      id: "one",
      section: "projects",
      field: "description",
      excerpt: label + "\nBuilt useful tools.",
    };
    const check = (quote) =>
      validateSemanticFindings(
        {
          findings: [
            findings(
              excerpt,
              "supporting-detail",
              "outcome-context-limited",
              quote,
              4,
            ),
          ],
        },
        [excerpt],
      ).find((item) => item.id.startsWith("supporting-detail:"));
    assert.equal(check(label).rating, null);
    assert.equal(check("Built useful tools.").rating, 4);
  }
});

test("technology headings scope their technology bullets but not subsequent accomplishments", () => {
  const excerpt = {
    id: "one",
    section: "projects",
    field: "description",
    excerpt:
      "Tools:\n• SQL\n• TypeScript\n• Built reports.\n\n• Maintained tools",
  };
  const check = (quote) =>
    validateSemanticFindings(
      {
        findings: [
          findings(
            excerpt,
            "supporting-detail",
            "outcome-context-limited",
            quote,
            4,
          ),
        ],
      },
      [excerpt],
    ).find((item) => item.id.startsWith("supporting-detail:"));
  assert.equal(check("SQL").rating, null);
  assert.equal(check("TypeScript").rating, null);
  assert.equal(check("Built reports.").rating, 4);
  assert.equal(check("Maintained tools").rating, 4);
});
