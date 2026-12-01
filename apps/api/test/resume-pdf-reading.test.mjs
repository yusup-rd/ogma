import { test } from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import { ConfigService } from "@nestjs/config";
import { resolveResume } from "@ogma/contracts/resolve-resume";
import { resumeDocumentSchema } from "@ogma/contracts/resume-workspace";
import { DocumentPrototypeService } from "../dist/document-prototype/document-prototype.service.js";
import { ImportExtractionService } from "../dist/imports/import-extraction.service.js";
import { getResumeLayout } from "../dist/resume-layouts/layout-catalog.js";
import { layoutDraftSchema } from "../dist/resume-layouts/layout-draft.js";
import { renderResumeLayout } from "../dist/resume-layouts/render-resume-layout.js";
import { paginateResume } from "../dist/resume-layouts/paginate-resume.js";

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
