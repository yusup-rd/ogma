import { test } from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import { randomUUID } from "node:crypto";
import { URL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { resumeDocumentSchema } from "@ogma/contracts/resume-workspace";

// Opt in only with a migrated, disposable PostgreSQL database. No HTTP listener,
// auth shortcut, real owner record or browser session is created by this test.
test(
  "persisted import, shared Library source, independent CVs, exports and report reopen",
  {
    skip: !process.env.OGMA_DATABASE_VERIFICATION_URL,
    timeout: 120_000,
  },
  async () => {
    const url = new URL(process.env.OGMA_DATABASE_VERIFICATION_URL);
    assert.match(
      url.pathname,
      /^\/ogma_m4_[a-z0-9_]+$/u,
      "use a dedicated ogma_m4_ verification database",
    );
    const previous = process.env.DATABASE_URL;
    process.env.DATABASE_URL = url.href;
    try {
      const { NestFactory } = await import("@nestjs/core");
      const { AppModule } = await import("../dist/app.module.js");
      const { DatabaseService } =
        await import("../dist/database/database.service.js");
      const { ResumesService } =
        await import("../dist/resumes/resumes.service.js");
      const { ResumeImportService } =
        await import("../dist/resumes/resume-import.service.js");
      const { ResumeAnalysisService } =
        await import("../dist/resumes/resume-analysis.service.js");
      const { ResumeCheckpointsService } =
        await import("../dist/resumes/resume-checkpoints.service.js");
      const { DocumentPrototypeService } =
        await import("../dist/document-prototype/document-prototype.service.js");
      const { ImportExtractionService } =
        await import("../dist/imports/import-extraction.service.js");
      const { renderResumeLayout } =
        await import("../dist/resume-layouts/render-resume-layout.js");
      const { renderResumeWord } =
        await import("../dist/resume-layouts/render-resume-word.js");
      const { paginateResume } =
        await import("../dist/resume-layouts/paginate-resume.js");
      const { sampleContent } =
        await import("../dist/resume-layouts/demo-resume.js");
      let app;
      let ownerId;
      try {
        app = await NestFactory.createApplicationContext(AppModule, {
          logger: false,
        });
        const database = app.get(DatabaseService);
        const owner = await database.owner.create({
          data: {
            identityIssuer: "https://identity.example.test",
            identitySubject: randomUUID(),
          },
        });
        ownerId = owner.id;
        const resumes = app.get(ResumesService);
        const imports = app.get(ResumeImportService);
        const renderer = app.get(DocumentPrototypeService);
        const parser = app.get(ImportExtractionService);
        const content = globalThis.structuredClone(sampleContent);
        const entryId = randomUUID();
        const libraryId = randomUUID();
        content.experience[0].id = entryId;
        const job = content.experience[0];
        const libraryContent = {
          kind: "experience",
          fields: {
            position: job.position,
            employer: job.employer,
            location: job.location,
            employmentType: job.employmentType,
            startDate: job.startDate,
            endDate: job.endDate,
          },
          current: job.current,
          description: job.description,
          projects: job.projects,
        };
        const document = resumeDocumentSchema.parse({
          schemaVersion: 1,
          layoutId: "classic",
          settings: {},
          hidden: [],
          content,
          librarySources: [
            { entryId, libraryId, revision: 1, content: libraryContent },
          ],
        });
        const first = await imports.commit(
          ownerId,
          randomUUID(),
          "Synthetic reviewed import",
          document,
          [{ id: libraryId, content: libraryContent }],
        );
        let second = await resumes.duplicate(ownerId, first.id, randomUUID());
        second.document.layoutId = "double-column";
        second.document.content.experience[0].position = "Application Engineer";
        second = await resumes.save(
          ownerId,
          second.id,
          second.draftRevision,
          "Synthetic second application",
          second.document,
        );
        second = await resumes.get(ownerId, second.id);
        const original = await resumes.get(ownerId, first.id);
        assert.equal(
          original.document.content.experience[0].position,
          job.position,
        );
        assert.equal(second.document.librarySources[0].libraryId, libraryId);
        assert.equal(
          await database.libraryEntry.count({ where: { ownerId } }),
          1,
        );
        for (const saved of [first, second]) {
          const { draft, layout } = await resumes.getRenderSnapshot(
            ownerId,
            saved.id,
            saved.draftRevision,
          );
          for (const format of ["pdf", "docx"]) {
            const bytes =
              format === "pdf"
                ? await renderer.printPdf(
                    renderResumeLayout(draft, layout),
                    paginateResume,
                  )
                : await renderResumeWord(draft, layout);
            const review = await parser.extract({
              format,
              base64: bytes.toString("base64"),
            });
            assert.match(review.text, /Northstar Studio/u);
            assert(review.links.length > 0);
          }
        }
        const analysis = app.get(ResumeAnalysisService);
        const run = await analysis.run(
          ownerId,
          first.id,
          first.draftRevision,
          "pdf",
        );
        let report;
        for (let attempt = 0; attempt < 120; attempt++) {
          report = await analysis.getRun(ownerId, first.id, run.id);
          if (report.status !== "running") break;
          await wait(250);
        }
        assert.equal(report.status, "complete");
        assert.equal(
          report.checks.find((check) => check.id === "entry-reading-order")
            .rating,
          5,
        );
        const checkpoints = app.get(ResumeCheckpointsService);
        const checkpoint = await checkpoints.create(
          ownerId,
          first.id,
          randomUUID(),
          "Verified export",
          first.draftRevision,
        );
        let changed = await resumes.get(ownerId, first.id);
        changed.document.content.summary = "A temporary synthetic edit.";
        changed = await resumes.save(
          ownerId,
          first.id,
          first.draftRevision,
          first.title,
          changed.document,
        );
        await checkpoints.restore(
          ownerId,
          first.id,
          checkpoint.id,
          randomUUID(),
          changed.draftRevision,
        );
        const reopened = await resumes.get(ownerId, first.id);
        assert.equal(
          reopened.document.content.summary,
          document.content.summary,
        );
        assert(reopened.draftRevision > changed.draftRevision);
        assert.deepEqual(
          (await analysis.latest(ownerId, first.id, "pdf")).result,
          report,
        );
        await assert.rejects(
          resumes.get(randomUUID(), first.id),
          /not found/iu,
        );
      } finally {
        if (app) {
          try {
            const database = app.get(DatabaseService);
            if (ownerId) {
              await database.resume.deleteMany({ where: { ownerId } });
              await database.libraryEntry.deleteMany({ where: { ownerId } });
              await database.owner.delete({ where: { id: ownerId } });
            }
          } finally {
            await app.close();
          }
        }
      }
    } finally {
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    }
  },
);
