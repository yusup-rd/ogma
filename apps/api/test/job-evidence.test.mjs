import assert from "node:assert/strict";
import { test } from "node:test";
import { evidence, tailored } from "../dist/jobs/job-evidence.js";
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
  document.content.summary = "Built 7 tools. Created 3 projects.";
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
  assert.throws(
    () => prepare("Built 12 tools with React."),
    /selected evidence/,
  );
  assert.throws(
    () => prepare("Built 7 tools with Python."),
    /selected evidence/,
  );
});
