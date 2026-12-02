import { test } from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import { ConfigService } from "@nestjs/config";
import { resolveResume } from "@ogma/contracts/resolve-resume";
import { resumeDocumentSchema } from "@ogma/contracts/resume-workspace";
import { DocumentPrototypeService } from "../dist/document-prototype/document-prototype.service.js";
import { ImportExtractionService } from "../dist/imports/import-extraction.service.js";
import {
  getResumeLayout,
  resumeLayouts,
} from "../dist/resume-layouts/layout-catalog.js";
import { sampleContent } from "../dist/resume-layouts/demo-resume.js";
import { inspectReadingOrder } from "../dist/resumes/resume-reading-order.js";
import { renderResumeWord } from "../dist/resume-layouts/render-resume-word.js";
import { wordReportInputs } from "../dist/resumes/resume-word-report-inputs.js";
import { exportDiagnostics } from "../dist/resumes/resume-report-rules.js";
import { layoutDraftSchema } from "../dist/resume-layouts/layout-draft.js";
import { renderResumeLayout } from "../dist/resume-layouts/render-resume-layout.js";
import { paginateResume } from "../dist/resume-layouts/paginate-resume.js";

test("language evidence targets its editor section rather than a synthetic entry", async () => {
  const renderer = new DocumentPrototypeService(
    new ConfigService({ CHROMIUM_CHANNEL: process.env.CHROMIUM_CHANNEL }),
  );
  try {
    const layout = getResumeLayout("classic");
    const content = {
      ...sampleContent,
      languages: [{ id: "language-one", name: "English", level: "Native" }],
    };
    const document = resumeDocumentSchema.parse({
      schemaVersion: 1,
      layoutId: layout.id,
      settings: {},
      hidden: [],
      content,
    });
    const draft = layoutDraftSchema.parse(resolveResume(document, layout));
    const inspection = await renderer.inspectResume(
      renderResumeLayout(draft, layout),
      paginateResume,
    );
    const units = inspection.readingUnits.filter(
      (unit) => unit.section === "languages",
    );
    assert(units.length > 0);
    assert(units.every((unit) => unit.entry === ""));
  } finally {
    await renderer.onModuleDestroy();
  }
});

test("all 24 layouts align entry text with PDF extraction and tagged order", async (context) => {
  const renderer = new DocumentPrototypeService(
    new ConfigService({ CHROMIUM_CHANNEL: process.env.CHROMIUM_CHANNEL }),
  );
  const parser = new ImportExtractionService();
  try {
    assert.equal(resumeLayouts.length, 24);
    for (const layout of resumeLayouts) {
      await context.test(layout.id, async () => {
        const document = resumeDocumentSchema.parse({
          schemaVersion: 1,
          layoutId: layout.id,
          settings: {},
          hidden: [],
          content: sampleContent,
        });
        const draft = layoutDraftSchema.parse(resolveResume(document, layout));
        const html = renderResumeLayout(draft, layout);
        const inspection = await renderer.inspectResume(html, paginateResume);
        assert(
          inspection.readingUnits.every(
            (unit) => !unit.section.startsWith("proficiency:"),
          ),
        );
        for (const unit of inspection.readingUnits.filter((item) =>
          item.field.startsWith("project:"),
        ))
          assert.match(unit.entry, /^experience:/u);
        const bytes = await renderer.printPdf(html, paginateResume);
        const extracted = await parser.extract(
          { format: "pdf", base64: bytes.toString("base64") },
          true,
        );
        const reading = inspectReadingOrder(
          inspection.readingUnits,
          extracted.readingPages,
        );
        assert.equal(reading.rating, 5, reading.reason);
        assert.equal(
          inspection.overflow,
          false,
          "document should fit measured pages",
        );
      });
    }
  } finally {
    await renderer.onModuleDestroy();
  }
});

test("all layouts retain long entries, nested bullets, repeated titles and Cyrillic", async (context) => {
  const renderer = new DocumentPrototypeService(
    new ConfigService({ CHROMIUM_CHANNEL: process.env.CHROMIUM_CHANNEL }),
  );
  const parser = new ImportExtractionService();
  const paragraph = (text) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const content = globalThis.structuredClone(sampleContent);
  content.experience[1].position = content.experience[0].position;
  content.experience[0].description.content = Array.from(
    { length: 45 },
    (_, index) => ({
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            paragraph(
              `Delivered verification case ${index + 1} with reproducible reports for field operations. Проверил порядок текста и сохранил результаты проекта.`,
            ),
            {
              type: "bulletList",
              content: [
                {
                  type: "listItem",
                  content: [
                    paragraph(
                      `Documented nested evidence ${index + 1} for the engineering team.`,
                    ),
                  ],
                },
              ],
            },
          ],
        },
      ],
    }),
  );
  try {
    for (const layout of resumeLayouts)
      await context.test(layout.id, async () => {
        const document = resumeDocumentSchema.parse({
          schemaVersion: 1,
          layoutId: layout.id,
          settings: {},
          hidden: [],
          content,
        });
        const draft = layoutDraftSchema.parse(resolveResume(document, layout));
        draft.style.workProjectTables = true;
        draft.style.projectTable = true;
        const html = renderResumeLayout(draft, layout);
        const inspection = await renderer.inspectResume(html, paginateResume);
        assert(inspection.pageCount > 1);
        const bytes = await renderer.printPdf(html, paginateResume);
        const extracted = await parser.extract(
          { format: "pdf", base64: bytes.toString("base64") },
          true,
        );
        const result = inspectReadingOrder(
          inspection.readingUnits,
          extracted.readingPages,
        );
        assert.equal(result.rating, 5, result.reason);
        assert.match(extracted.text, /Проверил/);
        assert.equal(inspection.overflow, false);
      });
  } finally {
    await renderer.onModuleDestroy();
  }
});

test("Word round trips preserve text and hyperlinks across every layout", async (context) => {
  const parser = new ImportExtractionService();
  const content = globalThis.structuredClone(sampleContent);
  content.summary += " Разработка и проверка документов: Проекты команды.";
  for (const layout of resumeLayouts)
    await context.test(layout.id, async () => {
      const document = resumeDocumentSchema.parse({
        schemaVersion: 1,
        layoutId: layout.id,
        settings: {},
        hidden: [],
        content,
      });
      const draft = layoutDraftSchema.parse(resolveResume(document, layout));
      const bytes = await renderResumeWord(draft, layout);
      const extracted = await parser.extract({
        format: "docx",
        base64: bytes.toString("base64"),
      });
      const checks = exportDiagnostics(
        draft.content,
        wordReportInputs(draft, layout),
        extracted,
        "docx",
      );
      for (const id of ["text-coverage", "field-coverage", "links"])
        assert.equal(
          checks.find((check) => check.id === id).rating,
          5,
          `${layout.id}: ${id}`,
        );
      assert.match(extracted.text, /Проекты команды/);
      assert.equal(
        checks.find((check) => check.id === "entry-reading-order").rating,
        null,
      );
    });
});

test("PDF list text stays between its surrounding paragraphs across resume layouts", async () => {
  const paragraph = (text) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const bullet = (text) => ({
    type: "bulletList",
    content: [{ type: "listItem", content: [paragraph(text)] }],
  });
  const renderer = new DocumentPrototypeService(
    new ConfigService({ CHROMIUM_CHANNEL: process.env.CHROMIUM_CHANNEL }),
  );
  const parser = new ImportExtractionService();
  try {
    for (const layoutId of ["classic", "essential", "timeline"]) {
      const document = resumeDocumentSchema.parse({
        schemaVersion: 1,
        layoutId,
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
            linkedin: "",
            github: "",
            website: "",
          },
          targetTitle: "Engineer",
          summary: "Builds reliable tools.",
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
                  paragraph("Tools: TypeScript"),
                  bullet(
                    "Applied modular coding practices, reducing errors in new",
                  ),
                  paragraph("features."),
                  paragraph("Context before another list."),
                  bullet("Maintained stock reports."),
                  paragraph("Context after the list."),
                ],
              },
            },
          ],
          projects: [],
          education: [],
          skills: [],
          certifications: [],
          awards: [],
          volunteering: [],
          publications: [],
        },
      });
      const layout = getResumeLayout(layoutId);
      const draft = layoutDraftSchema.parse(resolveResume(document, layout));
      const bytes = await renderer.printPdf(
        renderResumeLayout(draft, layout),
        paginateResume,
      );
      const extracted = await parser.extract({
        format: "pdf",
        base64: bytes.toString("base64"),
      });
      const text = extracted.text.replace(/\s+/gu, " ");
      for (const phrase of [
        "Context before another list.",
        "Maintained stock reports.",
        "Context after the list.",
      ])
        assert(text.indexOf(phrase) >= 0, `${layoutId}: ${phrase}`);
      assert(
        text.indexOf("Tools: TypeScript") <
          text.indexOf("Applied modular coding practices") &&
          text.indexOf("Applied modular coding practices") <
            text.indexOf("Context after the list."),
        layoutId,
      );
      assert(
        text.includes(
          "Applied modular coding practices, reducing errors in new features.",
        ),
        layoutId,
      );
      assert(
        text.indexOf("Context before another list.") <
          text.indexOf("Maintained stock reports."),
        layoutId,
      );
      assert(
        text.indexOf("Maintained stock reports.") <
          text.indexOf("Context after the list."),
        layoutId,
      );
    }
  } finally {
    await renderer.onModuleDestroy();
  }
});
