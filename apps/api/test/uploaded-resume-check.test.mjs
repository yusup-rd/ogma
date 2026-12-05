import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { Document, Packer, Paragraph } from "docx";
import { ImportExtractionService } from "../dist/imports/import-extraction.service.js";
import { proposeImportedResume } from "../dist/imports/propose-imported-resume.js";
import { UploadedResumeCheckService } from "../dist/resumes/uploaded-resume-check.service.js";
import { ResumeAnalysisService } from "../dist/resumes/resume-analysis.service.js";
import { diagnostic } from "../dist/resumes/resume-report-rules.js";
import { ConfigService } from "@nestjs/config";
import process from "node:process";
import { resolveResume } from "@ogma/contracts/resolve-resume";
import { DocumentPrototypeService } from "../dist/document-prototype/document-prototype.service.js";
import { sampleContent } from "../dist/resume-layouts/demo-resume.js";
import { getResumeLayout } from "../dist/resume-layouts/layout-catalog.js";
import { layoutDraftSchema } from "../dist/resume-layouts/layout-draft.js";
import { renderResumeLayout } from "../dist/resume-layouts/render-resume-layout.js";
import { renderResumeWord } from "../dist/resume-layouts/render-resume-word.js";
import { paginateResume } from "../dist/resume-layouts/paginate-resume.js";

const config = () => ({
  available: true,
  provider: "AI",
  model: "synthetic-review",
  endpoint: "https://ai.example.test",
});
const fixture = (
  text = "Jordan Example\nSUMMARY\nBuilt internal tools that simplify weekly reporting.",
) => ({
  text,
  pageCount: 1,
  warnings: [],
  links: [],
  requiresManualEntry: !text.trim(),
});
function setup(extracted = fixture(), analyze) {
  const calls = [];
  const ai = {
    configuration: config,
    analyze:
      analyze ??
      (async (excerpts) => {
        calls.push(excerpts);
        return excerpts.map((excerpt, index) => ({
          ...diagnostic(
            "clarity",
            4,
            "The action is clear; shorten the phrasing.",
            "Review this passage.",
            [excerpt],
          ),
          id: `clarity-${index}`,
          source: "ai",
        }));
      }),
  };
  const extraction = { extract: async () => extracted };
  const forbidden = new Proxy(
    {},
    {
      get: () => {
        throw new Error(
          "Uploaded checks must not render or write a saved resume",
        );
      },
    },
  );
  const analysis = new ResumeAnalysisService(
    forbidden,
    forbidden,
    extraction,
    forbidden,
    ai,
  );
  const uploads = new UploadedResumeCheckService(extraction, analysis, ai);
  const upload = () =>
    uploads.upload("owner", {
      name: "Synthetic CV.pdf",
      format: "pdf",
      base64: "c3ludGhldGlj",
    });
  return { uploads, analysis, calls, upload, ai };
}
async function finished(uploads, id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = uploads.latest("owner", id);
    if (result.latestRun?.status !== "running") {
      await setImmediate();
      return result;
    }
    await setImmediate();
  }
  assert.fail("Check did not complete");
}

test("uploads check the original extraction with no resume/Library writes or renderer calls", async () => {
  const { uploads, calls, upload } = setup();
  try {
    const review = await upload();
    assert.match(review.text, /Built internal tools/);
    uploads.run("owner", review.id, false);
    const { result } = await finished(uploads, review.id);
    assert.equal(result.status, "complete");
    assert.equal(calls.length, 0);
    assert.equal(result.format, "pdf");
    assert.ok(result.artifactFingerprint);
    for (const id of [
      "text-coverage",
      "field-coverage",
      "reading-order",
      "entry-reading-order",
      "links",
      "page-fit",
      "text-size",
      "identity",
      "sections",
      "entry-context",
      "dates",
      "social-links",
    ]) {
      assert.equal(
        result.checks.find((check) => check.id === id).rating,
        null,
        `${id} must not pass based on import guesses`,
      );
    }
    assert.match(result.message, /original uploaded file/);
  } finally {
    uploads.onModuleDestroy();
  }
});

test("owner scope, expiry and consent binding protect uploaded private content", async () => {
  const { uploads, calls, upload } = setup();
  try {
    const review = await upload();
    for (const read of [
      () => uploads.review("other-owner", review.id),
      () => uploads.latest("other-owner", review.id),
      () => uploads.consent("other-owner", review.id),
      () => uploads.run("other-owner", review.id, false),
    ])
      assert.throws(read, /expired/);
    assert.throws(
      () => uploads.run("owner", review.id, true, "0".repeat(64)),
      /Review the current text/,
    );
    assert.equal(calls.length, 0);
    const consent = uploads.consent("owner", review.id);
    assert.ok(consent.excerpts.length);
    uploads.run("owner", review.id, true, consent.fingerprint);
    const envelope = await finished(uploads, review.id);
    assert.equal(envelope.result.ai.status, "complete");
    assert.deepEqual(calls[0], consent.excerpts);
    // Consent is bound to this upload session, even for identical bytes.
    const other = await upload();
    assert.throws(
      () => uploads.run("owner", other.id, true, consent.fingerprint),
      /Review the current text/,
    );
    const originalNow = Date.now;
    try {
      Date.now = () => originalNow() + 61 * 60_000;
      assert.throws(() => uploads.latest("owner", review.id), /expired/);
    } finally {
      Date.now = originalNow;
    }
  } finally {
    uploads.onModuleDestroy();
  }
});

test("empty extraction records measured text failure and does not invent an AI review", async () => {
  const { uploads, calls, upload } = setup(fixture(""));
  try {
    const review = await upload();
    uploads.run("owner", review.id, false);
    const { latestRun } = await finished(uploads, review.id);
    assert.equal(latestRun.status, "incomplete");
    assert.equal(
      latestRun.checks.find((check) => check.id === "text-coverage").rating,
      0,
    );
    assert.equal(calls.length, 0);
    assert.match(latestRun.message, /No selectable text/);
  } finally {
    uploads.onModuleDestroy();
  }
});

test("new runs preserve earlier complete reports and share the saved-resume owner run slot", async () => {
  let release;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const { uploads, analysis, upload } = setup(fixture(), async () => {
    await waiting;
    return [];
  });
  try {
    const first = await upload();
    uploads.run("owner", first.id, false);
    const previous = (await finished(uploads, first.id)).result;
    const consent = uploads.consent("owner", first.id);
    uploads.run("owner", first.id, true, consent.fingerprint);
    assert.equal(uploads.latest("owner", first.id).result.id, previous.id);
    const second = await upload();
    assert.throws(
      () => uploads.run("owner", second.id, false),
      /already running/,
    );
    await assert.rejects(
      analysis.run("owner", "unused", 1, "pdf"),
      /already running/,
    );
    assert.equal(uploads.latest("owner", second.id).latestRun, null);
    release();
    const done = await finished(uploads, first.id);
    assert.ok(done.history.some((report) => report.id === previous.id));
  } finally {
    release();
    uploads.onModuleDestroy();
  }
});

test("an upload deadline releases the owner slot and cannot overwrite a later run", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const { uploads, upload } = setup(fixture(), async () => {
    await pending;
    return [];
  });
  try {
    const review = await upload();
    uploads.run(
      "owner",
      review.id,
      true,
      uploads.consent("owner", review.id).fingerprint,
    );
    await setImmediate();
    context.mock.timers.tick(8 * 60_000);
    await setImmediate();
    const timedOut = uploads.latest("owner", review.id).latestRun;
    assert.equal(timedOut.status, "incomplete");
    assert.match(timedOut.message, /timed out/);
    uploads.run("owner", review.id, false);
    const done = await finished(uploads, review.id);
    assert.equal(done.result.status, "complete");
    release();
    await setImmediate();
    const history = uploads.latest("owner", review.id).history;
    assert.equal(
      history.find((report) => report.id === timedOut.id).status,
      "incomplete",
    );
    assert.equal(uploads.latest("owner", review.id).result.id, done.result.id);
  } finally {
    release();
    uploads.onModuleDestroy();
  }
});

test("upload retention is bounded and uncertain sections receive clarity review only", async () => {
  const { uploads, upload } = setup(
    fixture(
      "Jordan Example\nPROJECTS\nAn ambiguous project\nBuilt a useful tool for coordinators.",
    ),
  );
  try {
    const first = await upload();
    const excerpts = uploads.consent("owner", first.id).excerpts;
    const unclassified = excerpts.filter(
      (excerpt) => excerpt.entryLabel === "Unclassified extracted text",
    );
    assert.ok(unclassified.length);
    assert.ok(unclassified.every((excerpt) => excerpt.section === "summary"));
    for (let count = 0; count < 5; count++) await upload();
    assert.throws(() => uploads.review("owner", first.id), /expired/);
  } finally {
    uploads.onModuleDestroy();
  }
});

test("an unmarked accomplishment is never consumed as a role or comma-separated location", async () => {
  const passage = "Built tools, saving time";
  const variants = [
    `Example Company 01/2022 - Present\nSoftware Engineer\n${passage}`,
    `Software Engineer\nExample Company 01/2022 - Present\n${passage}`,
    `Software Engineer\nExample Company\n01/2022 - Present London, UK • Full-time\n${passage}`,
    `Example Company 01/2022 - Present\n${passage}`,
    `Unrecognized role\nExample Company 01/2022 - Present\n${passage}`,
  ];
  for (const work of variants) {
    const { uploads, upload } = setup(
      fixture(`Jordan Example\nEXPERIENCE\n${work}`),
    );
    try {
      const review = await upload();
      assert.ok(
        uploads
          .consent("owner", review.id)
          .excerpts.some((excerpt) => excerpt.excerpt.includes(passage)),
        "the first accomplishment remains reviewable even when metadata is ambiguous",
      );
    } finally {
      uploads.onModuleDestroy();
    }
  }
});

test("commas in unmarked accomplishments do not turn them into locations", async () => {
  for (const passage of [
    "Coordinated releases, improving reliability",
    "Resolved incidents, restoring service",
    "Oversaw delivery, saving review time",
  ]) {
    const { uploads, upload } = setup(
      fixture(
        `Jordan Example\nEXPERIENCE\nSoftware Engineer\nExample Company 01/2022 - Present\n${passage}`,
      ),
    );
    try {
      const review = await upload();
      const consent = uploads.consent("owner", review.id);
      assert.ok(
        consent.excerpts.some(
          (excerpt) =>
            excerpt.section === "experience" &&
            excerpt.excerpt.includes(passage),
        ),
      );
    } finally {
      uploads.onModuleDestroy();
    }
  }
  for (const [source, expected] of [
    ["London, UK", "London, UK"],
    ["Location: Halifax, Nova Scotia", "Halifax, Nova Scotia"],
    ["Remote", "Remote"],
  ]) {
    const proposal = proposeImportedResume(
      `Jordan Example\nEXPERIENCE\nSoftware Engineer\nExample Company 01/2022 - Present\n${source}\nBuilt a useful tool.`,
      [],
    );
    assert.equal(proposal.document.content.experience[0].location, expected);
  }
});

test("standalone date-row metadata is parsed or remains available for review", () => {
  const parsed = proposeImportedResume(
    "Jordan Example\nEXPERIENCE\nSoftware Engineer\nExample Company\n01/2022 - Present London, UK • Full-time\nBuilt a useful tool.",
    [],
  );
  assert.equal(parsed.document.content.experience[0].location, "London, UK");
  assert.equal(
    parsed.document.content.experience[0].employmentType,
    "Full-time",
  );
  assert.ok(
    JSON.stringify(parsed.document.content.experience[0].description).includes(
      "Built a useful tool.",
    ),
  );
  const uncertain = proposeImportedResume(
    "Jordan Example\nEXPERIENCE\nSoftware Engineer\nExample Company\n01/2022 - Present Regional operations • Contract\nBuilt a useful tool.",
    [],
  );
  assert.equal(
    uncertain.document.content.experience[0].employmentType,
    "Contract",
  );
  assert.ok(uncertain.unmapped.includes("Regional operations"));
  assert.ok(
    JSON.stringify(
      uncertain.document.content.experience[0].description,
    ).includes("Built a useful tool."),
  );
});

test("uncertain role rows remain unclassified writing instead of becoming positions", async () => {
  for (const passage of [
    "Coordinated releases, improving reliability",
    "Responsible for product launches",
    "Resolved incidents, restoring service",
  ]) {
    const source = `Jordan Example\nEXPERIENCE\nExample Company 01/2022 - Present\n${passage}\nBuilt a useful tool.`;
    const proposal = proposeImportedResume(source, []);
    assert.equal(proposal.document.content.experience.length, 0);
    const { uploads, upload } = setup(fixture(source));
    try {
      const review = await upload();
      assert.ok(
        uploads
          .consent("owner", review.id)
          .excerpts.some(
            (excerpt) =>
              excerpt.section === "summary" &&
              excerpt.entryLabel === "Unclassified extracted text" &&
              excerpt.excerpt.includes(passage),
          ),
      );
    } finally {
      uploads.onModuleDestroy();
    }
  }
  const known = proposeImportedResume(
    "Jordan Example\nEXPERIENCE\nExample Company 01/2022 - Present\nSenior Software Engineer\nBuilt a useful tool.",
    [],
  );
  assert.equal(
    known.document.content.experience[0].position,
    "Senior Software Engineer",
  );
});

test("occupational titles outside the keyword set retain structured experience", () => {
  const accomplishment = "Taught reading skills to primary school students.";
  for (const title of [
    "Teacher",
    "Primary School Teacher",
    "Registered Nurse",
    "Teacher of English",
  ]) {
    for (const work of [
      `Example School 01/2022 - Present\n${title}\n${accomplishment}`,
      `${title}\nExample School 01/2022 - Present\n${accomplishment}`,
      `${title}\nExample School\n01/2022 - Present\n${accomplishment}`,
    ]) {
      const { document } = proposeImportedResume(
        `Jordan Example\nEXPERIENCE\n${work}`,
        [],
      );
      assert.equal(document.content.experience.length, 1);
      assert.equal(document.content.experience[0].position, title);
      assert.ok(
        JSON.stringify(document.content.experience[0].description).includes(
          accomplishment,
        ),
      );
    }
  }
  for (const passage of [
    "Coordinated releases, improving reliability",
    "Responsible for product launches",
    "Built Tools",
    "Won Awards",
    "Resolved incidents, restoring service",
    "Coordinated Releases",
    "Delivered Training Sessions",
    "Responsible For Product Launches",
  ]) {
    const proposal = proposeImportedResume(
      `Jordan Example\nEXPERIENCE\nExample School 01/2022 - Present\n${passage}`,
      [],
    );
    assert.equal(proposal.document.content.experience.length, 0);
    assert.ok(proposal.unmapped.includes(passage));
  }
});

test("accomplishments before dated employers stay in the preceding description", () => {
  for (const accomplishment of ["Built Tools", "Won Awards"]) {
    for (const employer of [
      "Example School 01/2022 - Present",
      "Example School\n01/2022 - Present",
    ]) {
      const proposal = proposeImportedResume(
        `Jordan Example\nEXPERIENCE\nExample Company 01/2020 - 12/2021\nEngineer\n${accomplishment}\n${employer}\nTeacher\nTaught reading skills.`,
        [],
      );
      const entries = proposal.document.content.experience;
      assert.equal(entries.length, 2);
      assert.equal(entries[0].position, "Engineer");
      assert.ok(
        JSON.stringify(entries[0].description).includes(accomplishment),
      );
      assert.equal(entries[1].position, "Teacher");
      assert.equal(entries[1].employer, "Example School");
    }
  }
});

test("a selected location preserves different metadata locations without changing writing", () => {
  const accomplishment = "Taught reading skills to primary school students.";
  for (const selected of ["Manchester, UK", "London, UK"]) {
    const proposal = proposeImportedResume(
      `Jordan Example\nEXPERIENCE\nTeacher\nExample School\n01/2022 - Present London, UK • Full-time\n${selected}\n${accomplishment}`,
      [],
    );
    const entry = proposal.document.content.experience[0];
    assert.equal(entry.location, selected);
    assert.equal(entry.employmentType, "Full-time");
    assert.ok(JSON.stringify(entry.description).includes(accomplishment));
    assert.equal(
      proposal.unmapped.includes("London, UK"),
      selected !== "London, UK",
    );
  }
});

test("actual exported work entries retain every bullet in uploaded AI consent", async (context) => {
  const renderer = new DocumentPrototypeService(
    new ConfigService({ CHROMIUM_CHANNEL: process.env.CHROMIUM_CHANNEL }),
  );
  const { analysis, ai, uploads: unused } = setup();
  unused.onModuleDestroy();
  const uploads = new UploadedResumeCheckService(
    new ImportExtractionService(),
    analysis,
    ai,
  );
  const content = globalThis.structuredClone(sampleContent);
  content.contact = {
    ...content.contact,
    firstName: "Jordan",
    lastName: "Example",
    pronouns: "",
    email: "jordan@example.test",
    phone: "",
    website: "",
    linkedin: "",
    github: "",
    address: "",
  };
  content.summary = "";
  content.experience = [{ ...content.experience[0], projects: [] }];
  for (const section of [
    "education",
    "projects",
    "skills",
    "languages",
    "certifications",
    "awards",
    "volunteering",
    "publications",
  ])
    content[section] = [];
  const expected = content.experience[0].description.content[0].content.map(
    (item) => item.content[0].content[0].text,
  );
  try {
    for (const layoutId of ["classic", "essential", "double-column"]) {
      const layout = getResumeLayout(layoutId);
      const draft = layoutDraftSchema.parse(
        resolveResume(
          { schemaVersion: 1, layoutId, settings: {}, hidden: [], content },
          layout,
        ),
      );
      for (const format of ["pdf", "docx"])
        await context.test(`${layoutId} ${format}`, async () => {
          const bytes =
            format === "pdf"
              ? await renderer.printPdf(
                  renderResumeLayout(draft, layout),
                  paginateResume,
                )
              : await renderResumeWord(draft, layout);
          const review = await uploads.upload("owner", {
            name: `Synthetic.${format}`,
            format,
            base64: bytes.toString("base64"),
          });
          const consent = uploads.consent("owner", review.id);
          for (const bullet of expected) {
            const excerpt = consent.excerpts.find((item) =>
              item.excerpt.includes(bullet),
            );
            assert.ok(
              excerpt,
              "every original accomplishment must be available for review",
            );
            assert.equal(
              excerpt.section,
              "experience",
              "known experience writing keeps its section policy",
            );
          }
          assert.equal(
            consent.excerpts.filter(
              (excerpt) => excerpt.section === "experience",
            ).length,
            expected.length,
            "job titles and dates are context, not writing targets",
          );
        });
    }
  } finally {
    uploads.onModuleDestroy();
    await renderer.onModuleDestroy();
  }
});

test("real DOCX parsing feeds original text into a temporary check", async () => {
  const bytes = await Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            new Paragraph("Jordan Example"),
            new Paragraph("SUMMARY"),
            new Paragraph("Built tools for volunteer coordinators."),
          ],
        },
      ],
    }),
  );
  const { analysis, ai, uploads: unused } = setup();
  unused.onModuleDestroy();
  const uploads = new UploadedResumeCheckService(
    new ImportExtractionService(),
    analysis,
    ai,
  );
  try {
    const review = await uploads.upload("owner", {
      name: "Synthetic.docx",
      format: "docx",
      base64: bytes.toString("base64"),
    });
    assert.match(review.text, /Built tools for volunteer coordinators/);
    uploads.run("owner", review.id, false);
    const { result } = await finished(uploads, review.id);
    assert.equal(result.format, "docx");
    assert.equal(result.status, "complete");
  } finally {
    uploads.onModuleDestroy();
  }
});
