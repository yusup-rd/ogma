import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkTailoring,
  evidence,
  tailored,
} from "../dist/jobs/job-evidence.js";
import { prepareProfile } from "../dist/jobs/job-profile.js";
import { blankDocument } from "../dist/resumes/resumes.service.js";

test("comparison keeps professional qualifiers without leaking saved logo bytes", () => {
  const document = globalThis.structuredClone(blankDocument);
  const logo =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+d7iEAAAAASUVORK5CYII=";
  document.content.experience.push({
    id: "work",
    employer: "Northstar",
    position: "Engineer",
    description: { type: "doc" },
    location: "",
    employmentType: "",
    startDate: "",
    endDate: "",
    current: false,
    logo,
  });
  document.content.skills.push({
    id: "tools",
    category: "Tools",
    skills: [{ id: "js", name: "JS", level: "Advanced" }],
  });
  document.content.certifications.push({
    id: "cert",
    name: "Software",
    provider: "School",
    startDate: "2020",
    endDate: "2025",
  });
  const cv = evidence(document);
  assert.equal(cv.document.content.experience[0].logo, logo);
  assert.ok(!cv.lines.join(" ").includes("data:image"));
  assert.deepEqual(cv.lines, [
    "Engineer · Northstar",
    "Tools · JS (Advanced)",
    "Software · School · Issued 2020 · Expires 2025",
  ]);
});

test("tailoring reuses segmentation, retains metrics and rejects ambiguity after an earlier change", () => {
  const document = globalThis.structuredClone(blankDocument);
  document.content.summary =
    "Built 3 projects. Built three projects. Created dashboards.";
  const cv = evidence(document);
  assert.equal(cv.editable(), cv.editable());
  assert.throws(
    () => tailored(cv, [{ index: 0, after: "Built 50 tools." }]),
    /selected evidence/,
  );
  assert.throws(
    () => tailored(cv, [{ index: 0, after: "Built 3 Kubernetes tools." }]),
    /selected evidence/,
  );
  assert.throws(
    () =>
      tailored(cv, [
        { index: 0, after: "Built three projects." },
        { index: 1, after: "Created three projects." },
      ]),
    /safely replaced/,
  );
  assert.equal(
    tailored(cv, [{ index: 0, after: "Created 3 projects." }]).document.content
      .summary,
    "Created 3 projects. Built three projects. Created dashboards.",
  );
});

test("profile summaries may omit numbers but cannot invent metrics or borrow unselected evidence", () => {
  const document = globalThis.structuredClone(blankDocument);
  document.content.summary = "Built 7 tools with React. Created 3 projects.";
  document.content.skills.push(
    ...["React", "Python"].map((name) => ({
      id: name,
      category: "Tools",
      skills: [{ id: name + "-skill", name, level: "" }],
    })),
  );
  const cv = evidence(document);
  const prepare = (summary) => prepareProfile(cv, "Engineer", summary, [0]);
  assert.equal(
    prepare("Built 7 tools with React.").document.content.summary,
    "Built 7 tools with React.",
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 7 tools using React.",
      "Created 7 tools using React.",
      true,
    ),
  );
  assert.throws(
    () => prepare("Built 12 tools with React."),
    /selected evidence/,
  );
  assert.throws(
    () => prepare("Built 7 tools with Python."),
    /selected evidence/,
  );
});

test("summaries may omit negative claims while preserving the polarity of retained claims", () => {
  const source = "Built dashboards. Did not manage deployments.";
  assert.doesNotThrow(() => checkTailoring(source, "Built dashboards.", true));
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 3 dashboards and did not manage deployments.",
      "Created 3 dashboards.",
      true,
    ),
  );
  assert.throws(
    () => checkTailoring(source, "Built dashboards."),
    /selected evidence/,
  );
  assert.throws(
    () => checkTailoring(source, "Managed deployments.", true),
    /selected evidence/,
  );
  assert.throws(
    () =>
      checkTailoring(
        "Did not manage deployments or monitor servers. Used React.",
        "Monitored servers with React.",
        true,
      ),
    /selected evidence/,
  );
  assert.throws(
    () =>
      checkTailoring(
        "Built dashboards. Did not build APIs.",
        "Did not build dashboards.",
        true,
      ),
    /selected evidence/,
  );
  const skill = "No experience with React. Built dashboards.";
  assert.doesNotThrow(() => checkTailoring(skill, "Built dashboards.", true));
  assert.throws(
    () => checkTailoring(skill, "Built dashboards with React.", true),
    /selected evidence/,
  );
  const list =
    "No experience with React, Vue, or Angular, but built dashboards.";
  assert.doesNotThrow(() => checkTailoring(list, "Built dashboards.", true));
  assert.throws(
    () => checkTailoring(list, "Built dashboards with Vue.", true),
    /selected evidence/,
  );
  assert.throws(
    () =>
      checkTailoring(
        list,
        "No experience with React, used Vue, or Angular, but built dashboards.",
      ),
    /selected evidence/,
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "I did not use Python, but I regularly used SQL.",
      "I did not use Python. I regularly used SQL.",
    ),
  );
  const platforms = "I did not use AWS — I used Azure.";
  assert.doesNotThrow(() => checkTailoring(platforms, platforms));
  assert.throws(
    () => checkTailoring(platforms, "I did not use AWS — I used AWS."),
    /selected evidence/,
  );
});

test("tailoring keeps metrics attached to their outcomes", () => {
  const source = "Built 3 tools and 7 dashboards.";
  assert.doesNotThrow(() =>
    checkTailoring(source, "Created 3 tools and 7 dashboards."),
  );
  assert.doesNotThrow(() => checkTailoring(source, "Created 3 tools.", true));
  for (const combined of [
    "Maintained dashboards and built 3 tools.",
    "Built 3 tools and maintained dashboards.",
  ]) {
    assert.doesNotThrow(() =>
      checkTailoring("Built 3 tools. Maintained dashboards.", combined, true),
    );
    assert.doesNotThrow(() =>
      checkTailoring(combined, "Created 3 tools.", true),
    );
    assert.throws(
      () => checkTailoring(combined, "Built 3 dashboards.", true),
      /selected evidence/,
    );
  }
  assert.doesNotThrow(() =>
    checkTailoring(source, "Built 7 dashboards.", true),
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 3 tools (Python) and 7 dashboards.",
      "Built 7 dashboards.",
      true,
    ),
  );
  for (const supplement of [
    "Built 3 tools (serving reports and 7 dashboards).",
    "Built 3 tools (serving reports, maintaining 7 dashboards).",
    "Built 3 tools (reports (internal) and 7 dashboards).",
  ]) {
    assert.doesNotThrow(() => checkTailoring(supplement, supplement, true));
    assert.throws(
      () => checkTailoring(supplement, "Built 7 dashboards.", true),
      /selected evidence/,
    );
  }
  const external = "Built 3 tools (serving reports) and 7 dashboards.";
  const internal = "Built 3 tools (serving reports and 7 dashboards).";
  for (const summary of [false, true]) {
    assert.throws(
      () => checkTailoring(internal, external, summary),
      /selected evidence/,
    );
    assert.throws(
      () => checkTailoring(external, internal, summary),
      /selected evidence/,
    );
  }
  const withSupplement = "Built 3 tools with React (serving 7 dashboards).";
  assert.doesNotThrow(() =>
    checkTailoring(withSupplement, "Built 3 tools.", true),
  );
  assert.throws(
    () => checkTailoring(withSupplement, "Built 7 dashboards.", true),
    /selected evidence/,
  );
  assert.doesNotThrow(() =>
    checkTailoring(external, "Built 7 dashboards.", true),
  );
  assert.doesNotThrow(() =>
    checkTailoring(external, "Built 3 tools and 7 dashboards.", true),
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 3 tools (serving 2 teams) and maintained 7 dashboards.",
      "Maintained 7 dashboards.",
      true,
    ),
  );
  for (const summary of [false, true]) {
    const qualified = "Built dashboards (no Vue).";
    assert.doesNotThrow(() =>
      checkTailoring(qualified, "Built dashboards.", summary),
    );
    assert.throws(
      () => checkTailoring(qualified, "Built dashboards (Vue).", summary),
      /selected evidence/,
    );
  }
  const testTools = "Built 3 test tools and 7 dashboards.";
  assert.doesNotThrow(() =>
    checkTailoring(testTools, "Built 3 test tools.", true),
  );
  assert.doesNotThrow(() =>
    checkTailoring(testTools, "Built 7 dashboards.", true),
  );
  const automated = "Built 3 automated test tools and 7 dashboards.";
  for (const retained of [
    "Built 3 automated test tools.",
    "Built 7 dashboards.",
  ])
    assert.doesNotThrow(() => checkTailoring(automated, retained, true));
  for (const object of [
    "testing tools",
    "automated testing tools",
    "monitoring tools",
  ])
    assert.doesNotThrow(() =>
      checkTailoring(
        `Built 3 ${object} and 7 dashboards.`,
        "Built 7 dashboards.",
        true,
      ),
    );
  const modified = "Built 3 tools and 7 dashboards with React.";
  assert.doesNotThrow(() => checkTailoring(modified, modified, true));
  assert.doesNotThrow(() => checkTailoring(modified, "Built 3 tools.", true));
  const implicit = "Built 3 tools engineers use and 7 dashboards with React.";
  const explicit =
    "Built 3 tools that engineers use and 7 dashboards with React.";
  assert.doesNotThrow(() =>
    checkTailoring(
      `${implicit} ${explicit}`,
      `${explicit} Built 3 tools engineers use.`,
      true,
    ),
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      modified + " Built 3 tools.",
      "Built 3 tools. " + modified,
      true,
    ),
  );
  const earlyBoundary =
    "Built 3 tools and 7 dashboards that engineers use and maintained 5 reports and 8 portals with React.";
  const lateBoundary =
    "Built 3 tools and 7 dashboards engineers use and maintained 5 reports and 8 portals with React.";
  for (const source of [
    `${lateBoundary} ${earlyBoundary}`,
    `${earlyBoundary} ${lateBoundary}`,
  ])
    assert.doesNotThrow(() =>
      checkTailoring(source, `${earlyBoundary} Maintained 5 reports.`, true),
    );
  const mixedModifier =
    "Built 3 tools and maintained 5 reports and 7 dashboards with React.";
  assert.doesNotThrow(() =>
    checkTailoring(mixedModifier, "Built 3 tools. Maintained 5 reports.", true),
  );
  assert.throws(
    () =>
      checkTailoring(
        mixedModifier + " Built 5 tools.",
        mixedModifier + " Maintained 5 reports.",
        true,
      ),
    /selected evidence/,
  );
  const teamOutcome =
    "Managed 5 teams that designed 3 tools and tested 7 dashboards.";
  assert.doesNotThrow(() => checkTailoring(teamOutcome, teamOutcome, true));
  assert.throws(
    () => checkTailoring(teamOutcome, "Tested 7 dashboards.", true),
    /selected evidence/,
  );
  assert.throws(
    () =>
      checkTailoring(
        "Built 3 tools if the team deployed 7 dashboards and I maintained 8 portals.",
        "Maintained 8 portals.",
        true,
      ),
    /selected evidence/,
  );
  for (const [source, unsupported] of [
    ["Built 3 tools excluding dashboards and 7 reports.", "Built 7 reports."],
    [
      "Trained 5 engineers with disabilities.",
      "Trained 5 engineers using disabilities.",
    ],
    ["Built 3 tools. Used React for reports.", "Built 3 tools with React."],
    [
      "Built 3 tools so other engineers could design reports and test 7 dashboards.",
      "Tested 7 dashboards.",
    ],
    ["Built 1 tool supporting dashboards and 7 reports.", "Built 7 reports."],
    [
      "Built 3 tools cataloguing reports and 7 dashboards.",
      "Built 7 dashboards.",
    ],
    [
      "Built 3 tools, cataloguing reports and 7 dashboards.",
      "Built 7 dashboards.",
    ],
    [
      "Trained 5 engineers maintaining reports and 7 dashboards.",
      "Trained 7 dashboards.",
    ],
    ["Built 3 tools to test reports and 7 dashboards.", "Built 7 dashboards."],
    [
      "Built 3 tools after colleagues tested reports and 7 dashboards.",
      "Built 7 dashboards.",
    ],
    [
      "Built 3 tools for testing both reports and 7 dashboards.",
      "Built 7 dashboards.",
    ],
    [
      "Built 3 tools to test reports and maintain 7 dashboards.",
      "Maintained 7 dashboards.",
    ],
  ]) {
    assert.doesNotThrow(() => checkTailoring(source, source, true));
    assert.throws(
      () => checkTailoring(source, unsupported, true),
      /selected evidence/,
    );
  }
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 3 tools and maintained 7 dashboards.",
      "Maintained 7 dashboards.",
      true,
    ),
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 3 tools to test reports and maintained 7 dashboards.",
      "Maintained 7 dashboards.",
      true,
    ),
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 3 tools to test reports and I maintained 7 dashboards.",
      "Maintained 7 dashboards.",
      true,
    ),
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 3 tools to test reports and I cut 7 steps.",
      "Cut 7 steps.",
      true,
    ),
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 3 tools that the team used and I maintained 7 dashboards.",
      "Maintained 7 dashboards.",
      true,
    ),
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Built 3 tools that 7 teams used.",
      "Built 3 tools 7 teams used.",
      true,
    ),
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Reduced 3 queues to 1 and maintained 7 dashboards.",
      "Maintained 7 dashboards.",
      true,
    ),
  );
  const testToolsAndReports =
    "Built 3 test tools and maintained 5 reports and 7 dashboards.";
  assert.doesNotThrow(() =>
    checkTailoring(testToolsAndReports, "Built 3 test tools.", true),
  );
  assert.throws(
    () => checkTailoring(testToolsAndReports, "Built 7 dashboards.", true),
    /selected evidence/,
  );
  const mixed = "Built 3 tools and maintained 5 reports and 7 dashboards.";
  assert.doesNotThrow(() =>
    checkTailoring(mixed, "Maintained 7 dashboards.", true),
  );
  assert.throws(
    () => checkTailoring(mixed, "Built 7 dashboards.", true),
    /selected evidence/,
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Maintained 5 reports and 8 portals.",
      "Maintained 8 portals.",
      true,
    ),
  );
  for (const nested of [
    "Built 3 tools and maintained 5 reports with 7 dashboards and 8 portals.",
    "Maintained 5 reports with dashboards and 8 portals.",
  ]) {
    assert.doesNotThrow(() => checkTailoring(nested, nested, true));
    assert.throws(
      () => checkTailoring(nested, "Maintained 8 portals.", true),
      /selected evidence/,
    );
  }
  for (const ambiguous of [
    "Built 3 tools and maintained reports and 7 dashboards.",
    "Built 3 tools while 7 dashboards were maintained.",
    "Built 3 tools that tested 7 dashboards and 8 portals.",
  ]) {
    assert.doesNotThrow(() => checkTailoring(ambiguous, ambiguous, true));
    assert.throws(
      () => checkTailoring(ambiguous, "Built 7 dashboards.", true),
      /selected evidence/,
    );
  }
  assert.throws(
    () =>
      checkTailoring(
        "Built 3 tools that tested 7 dashboards and 8 portals.",
        "Built 8 portals.",
        true,
      ),
    /selected evidence/,
  );
  const releases = "Tested 3 releases and deployed none.";
  assert.doesNotThrow(() =>
    checkTailoring(releases, "Tested 3 releases.", true),
  );
  assert.throws(
    () =>
      checkTailoring(
        releases,
        "Tested 3 releases and deployed the releases.",
        true,
      ),
    /selected evidence/,
  );
  assert.doesNotThrow(() =>
    checkTailoring(
      "Reduced errors by 20% and improved speed by 30%.",
      "Improved speed by 30%.",
      true,
    ),
  );
  assert.throws(
    () => checkTailoring(source, "Built 7 tools.", true),
    /selected evidence/,
  );
  for (const summary of [false, true])
    assert.throws(
      () =>
        checkTailoring(source, "Created 7 tools and 3 dashboards.", summary),
      /selected evidence/,
    );
  assert.throws(
    () =>
      checkTailoring(
        "Reduced errors by 20%. Improved speed by 30%.",
        "Improved speed by 20%.",
        true,
      ),
    /selected evidence/,
  );
});
