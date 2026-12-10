import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { Buffer } from "node:buffer";
import { URL } from "node:url";
import {
  createJobSchema,
  jobListSchema,
  jobDetailsSchema,
  updateJobSchema,
} from "@ogma/contracts/jobs";

const details = {
  company: "Synthetic Northstar",
  role: "Software engineer",
  description: "Build accessible tools.",
  postingUrl: "https://example.test/jobs/engineer",
  status: "saved",
};

const linkedProjectContent = (sampleContent) => {
  const description = {
    type: "doc",
    content: Array.from({ length: 300 }, (_, index) => ({
      type: "paragraph",
      content: [
        {
          type: "text",
          text:
            index === 299
              ? "Final authored paragraph marker."
              : "Synthetic linked project evidence.",
        },
      ],
    })),
  };
  return {
    ...globalThis.structuredClone(sampleContent),
    experience: [
      {
        ...sampleContent.experience[0],
        id: "work",
        projects: Array.from({ length: 50 }, (_, i) => ({
          id: `direct-${i}`,
          name: `Direct ${i}`,
          description: { type: "doc", content: [] },
        })),
      },
    ],
    projects: Array.from({ length: 50 }, (_, i) => ({
      id: `linked-${i}`,
      name: `Linked ${i}`,
      organization: "Synthetic organization",
      startDate: "2026-01",
      endDate: "2026-03",
      workEntryId: "work",
      description: i === 0 ? description : { type: "doc", content: [] },
    })),
  };
};

test("job input rejects unsafe links, empty roles, invalid states and unbounded descriptions", () => {
  for (const patch of [
    { company: " " },
    { role: "" },
    { status: "unknown" },
    { postingUrl: "javascript:alert(1)" },
    { postingUrl: "file:///private" },
    { postingUrl: "not a url" },
    { postingUrl: "https://name:secret@example.test" },
    { description: "x".repeat(50001) },
  ]) {
    assert.equal(
      createJobSchema.safeParse({ id: randomUUID(), ...details, ...patch })
        .success,
      false,
    );
  }
  assert.equal(
    createJobSchema.parse({
      id: randomUUID(),
      ...details,
      company: " Northstar ",
      postingUrl: "",
    }).company,
    "Northstar",
  );
  assert.equal(
    updateJobSchema.safeParse({ ...details, archived: false }).success,
    false,
  );
});

test("job controllers require owner identity and validate requests before writing", async () => {
  const { JobsController } = await import("../dist/jobs/jobs.controller.js");
  const controller = new JobsController(
    {
      create() {
        assert.fail("invalid input must not write");
      },
    },
    {},
  );
  assert.throws(() => controller.list({}), /Unauthorized/);
  const { ResumesController } =
    await import("../dist/resumes/resumes.controller.js");
  const resumeController = new ResumesController({
    setArchived() {
      assert.fail("missing archive revision must not write");
    },
  });
  assert.throws(
    () =>
      resumeController.archive({ ownerId: randomUUID() }, randomUUID(), {
        archived: true,
      }),
    /Invalid resume details/,
  );

  assert.throws(
    () =>
      controller.create(
        { ownerId: randomUUID() },
        { id: randomUUID(), ...details, role: " " },
      ),
    /Check the company/,
  );
  assert.throws(
    () => controller.record({ ownerId: randomUUID() }, randomUUID(), {}),
    /Check the submission ID, checkpoint ID and application revision/,
  );
});

test("PATCH cannot update a job created after its row-lock query found no row", async () => {
  const { JobsService } = await import("../dist/jobs/jobs.service.js");
  let created = false;
  let unlockedReads = 0;
  const jobs = new JobsService({
    $transaction: async (run) =>
      run({
        $queryRaw: async () => {
          // Another transaction commits creation just after the lock query's
          // snapshot found no row. This transaction did not acquire its lock.
          created = true;
          return [];
        },
        job: {
          findUnique: async () => {
            unlockedReads++;
            assert.fail("must not read the newly committed, unlocked row");
          },
        },
      }),
  });
  const owner = randomUUID();
  const id = randomUUID();
  const results = await Promise.allSettled([
    jobs.update(owner, id, 1, details, false),
    jobs.update(owner, id, 1, details, false),
  ]);
  assert.equal(created, true);
  assert.equal(unlockedReads, 0);
  assert(results.every((result) => result.status === "rejected"));
  for (const result of results)
    assert.match(result.reason.message, /changed elsewhere/);
});

test("resume selection does not read a newly created row when no resume was locked", async () => {
  const { snapshotApplicationResume } =
    await import("../dist/jobs/job-resume-snapshot.js");
  await assert.rejects(
    snapshotApplicationResume(
      {
        $queryRaw: async () => [],
        resume: {
          findUnique: async () =>
            assert.fail("must not read an unlocked resume"),
        },
      },
      randomUUID(),
      { id: randomUUID(), expectedRevision: 1 },
    ),
    /Selected resume not found/,
  );
});

test("version-1 snapshots accept normalized linked projects without relaxing editable input", async () => {
  const { layoutDraftSchema, resolvedLayoutSnapshotV1Schema } =
    await import("../dist/resume-layouts/layout-draft.js");
  const { sampleContent } =
    await import("../dist/resume-layouts/demo-resume.js");
  const { getResumeLayout } =
    await import("../dist/resume-layouts/layout-catalog.js");
  const { defaultStyle } = await import("@ogma/contracts/resolve-resume");
  const input = {
    layoutId: "classic",
    style: defaultStyle(getResumeLayout("classic")),
    content: linkedProjectContent(sampleContent),
  };
  const normalized = layoutDraftSchema.parse(input);
  assert.equal(normalized.content.experience[0].projects.length, 100);
  assert.equal(
    normalized.content.experience[0].projects[50].description.content.length,
    301,
  );
  assert.equal(layoutDraftSchema.safeParse(normalized).success, false);
  const snapshot = resolvedLayoutSnapshotV1Schema.parse(
    JSON.parse(JSON.stringify(normalized)),
  );
  assert.deepEqual(snapshot, normalized);
  assert.equal(
    layoutDraftSchema.safeParse({
      ...input,
      content: {
        ...input.content,
        projects: [...input.content.projects, input.content.projects[0]],
      },
    }).success,
    false,
  );
});

test(
  "persisted jobs isolate owners, reject conflicts and preserve sent snapshots after CV deletion",
  { skip: !process.env.OGMA_JOBS_VERIFICATION_URL, timeout: 120000 },
  async (context) => {
    const url = new URL(process.env.OGMA_JOBS_VERIFICATION_URL);
    assert.match(
      url.pathname,
      /^\/ogma_m5_[a-z0-9_]+$/u,
      "use a dedicated disposable ogma_m5_ database",
    );
    const previous = process.env.DATABASE_URL;
    process.env.DATABASE_URL = url.href;
    let app;
    let testFailed = false;
    const cleanupFailures = [];
    const owners = [];
    try {
      const { NestFactory } = await import("@nestjs/core");
      const { AppModule } = await import("../dist/app.module.js");
      const { DatabaseService } =
        await import("../dist/database/database.service.js");
      const { JobsService } = await import("../dist/jobs/jobs.service.js");
      const { JobsController } =
        await import("../dist/jobs/jobs.controller.js");
      const { ResumesService } =
        await import("../dist/resumes/resumes.service.js");
      const { ResumeCheckpointsService } =
        await import("../dist/resumes/resume-checkpoints.service.js");
      const { ImportExtractionService } =
        await import("../dist/imports/import-extraction.service.js");
      app = await NestFactory.createApplicationContext(AppModule, {
        logger: false,
      });
      const db = app.get(DatabaseService);
      for (let i = 0; i < 2; i++)
        owners.push(
          (
            await db.owner.create({
              data: {
                identityIssuer: "https://example.test",
                identitySubject: randomUUID(),
              },
            })
          ).id,
        );
      const [owner, stranger] = owners;
      const jobs = app.get(JobsService);
      const resumes = app.get(ResumesService);
      const checkpoints = app.get(ResumeCheckpointsService);
      // Split the parent/relation read deliberately and commit an attachment
      // between them, exercising the same snapshot requirement as Prisma's
      // multi-statement relation loading against a real disposable database.
      const snapshotDetails = jobDetailsSchema.parse({
        ...details,
        status: "applied",
      });
      const snapshotJob = await jobs.create(
        owner,
        randomUUID(),
        snapshotDetails,
      );
      const snapshotSource = await resumes.create(
        owner,
        randomUUID(),
        "Snapshot fixture",
      );
      const snapshotReader = new JobsService({
        $transaction: (run, options) =>
          db.$transaction(
            (transaction) =>
              run({
                job: {
                  findMany: async (args) => {
                    const { submissions, ...parentSelect } = args.select;
                    const parents = await transaction.job.findMany({
                      ...args,
                      select: parentSelect,
                    });
                    await jobs.update(
                      owner,
                      snapshotJob.id,
                      snapshotJob.revision,
                      snapshotDetails,
                      false,
                      {
                        id: snapshotSource.id,
                        expectedRevision: snapshotSource.draftRevision,
                      },
                    );
                    const copies = await transaction.jobSubmission.findMany({
                      where: { jobId: { in: parents.map((row) => row.id) } },
                      select: { ...submissions.select, jobId: true },
                      orderBy: submissions.orderBy,
                    });
                    return parents.map((row) => ({
                      ...row,
                      submissions: copies.filter(
                        (copy) => copy.jobId === row.id,
                      ),
                    }));
                  },
                },
              }),
            options,
          ),
      });
      const consistent = (await snapshotReader.list(owner, "all")).find(
        (row) => row.id === snapshotJob.id,
      );
      assert.equal(consistent.revision, snapshotJob.revision);
      assert.equal(consistent.submissions.length, 0);
      const freshSnapshotJob = (await jobs.list(owner, "all")).find(
        (row) => row.id === snapshotJob.id,
      );
      assert.equal(freshSnapshotJob.revision, snapshotJob.revision + 1);
      assert.equal(freshSnapshotJob.submissions.length, 1);
      await assert.rejects(
        jobs.update(
          owner,
          snapshotJob.id,
          consistent.revision,
          snapshotDetails,
          false,
        ),
        (error) =>
          error.getStatus() === 409 &&
          error.getResponse().reason === "job_revision",
      );
      // Remove the isolated fixture so existing owner-list assertions stay exact.
      await jobs.deleteArchived(
        owner,
        snapshotJob.id,
        (
          await jobs.update(
            owner,
            snapshotJob.id,
            freshSnapshotJob.revision,
            snapshotDetails,
            true,
          )
        ).revision,
      );
      const { ContentLibraryService } =
        await import("../dist/content-library/content-library.service.js");
      const library = app.get(ContentLibraryService);
      const entry = await library.create(owner, randomUUID(), {
        kind: "skills",
        fields: { name: "Archive identity fixture" },
      });
      const archiveEntry = (row) =>
        library.archive(
          owner,
          row.id,
          row.revision,
          !row.archived,
          row.archiveToken ?? null,
        );
      const archivedA = await archiveEntry(entry);
      const restoredB = await archiveEntry(archivedA);
      assert.equal(restoredB.archived, false, "direct Undo restores the entry");
      assert.notEqual(restoredB.archiveToken, archivedA.archiveToken);
      const archivedC = await archiveEntry(restoredB);
      await assert.rejects(
        archiveEntry(archivedA),
        (error) => error.getStatus() === 409,
      );
      const restoredD = await archiveEntry(archivedC);
      await assert.rejects(
        archiveEntry(restoredB),
        (error) => error.getStatus() === 409,
      );
      assert.equal(
        restoredD.revision,
        entry.revision,
        "archive transitions do not create content revisions",
      );
      const id = randomUUID();
      let job = await jobs.create(owner, id, details);
      assert.equal((await jobs.create(owner, id, details)).id, job.id);
      await assert.rejects(
        jobs.create(owner, id, { ...details, role: "Changed retry" }),
        /already saved/,
      );
      await assert.rejects(jobs.create(stranger, id, details), /unavailable/);
      assert.deepEqual(await jobs.list(stranger, false), []);
      await assert.rejects(
        jobs.update(stranger, id, job.revision, details, false),
        /changed elsewhere/,
      );
      const resume = await resumes.create(owner, randomUUID(), "Historical CV");
      await resumes.save(owner, resume.id, resume.draftRevision, resume.title, {
        ...resume.document,
        content: {
          ...resume.document.content,
          summary: "Synthetic preserved experience.",
          contact: {
            ...resume.document.content.contact,
            firstName: "Alex",
            lastName: "Example",
          },
        },
      });
      const saved = await resumes.get(owner, resume.id);
      const checkpoint = await checkpoints.create(
        owner,
        saved.id,
        randomUUID(),
        "Application copy",
        saved.draftRevision,
      );
      await assert.rejects(
        jobs.recordSubmission(
          stranger,
          job.id,
          randomUUID(),
          checkpoint.id,
          job.revision,
        ),
        /not found/,
      );
      const otherJob = await jobs.create(stranger, randomUUID(), details);
      await assert.rejects(
        jobs.recordSubmission(
          stranger,
          otherJob.id,
          randomUUID(),
          checkpoint.id,
          otherJob.revision,
        ),
        /Checkpoint not found/,
      );
      assert.equal((await jobs.list(stranger, false))[0].revision, 1);
      const operation = randomUUID();
      // Simultaneous retries must create one history row and increment once.
      const recorded = await Promise.all([
        jobs.recordSubmission(
          owner,
          job.id,
          operation,
          checkpoint.id,
          job.revision,
        ),
        jobs.recordSubmission(
          owner,
          job.id,
          operation,
          checkpoint.id,
          job.revision,
        ),
      ]);
      assert.equal(recorded[0].submissions.length, 1);
      assert.equal(recorded[1].revision, 2);
      job = recorded[1];
      assert.equal(job.status, "applied");
      await assert.rejects(
        jobs.recordSubmission(owner, id, operation, randomUUID(), job.revision),
        /already used for another checkpoint/,
      );
      jobListSchema.parse(
        JSON.parse(JSON.stringify(await jobs.list(owner, false))),
      );
      await assert.rejects(
        jobs.update(owner, id, 1, details, false),
        /changed elsewhere/,
      );
      const simultaneous = await Promise.allSettled([
        jobs.update(
          owner,
          id,
          job.revision,
          { ...details, role: "First edit" },
          false,
        ),
        jobs.update(
          owner,
          id,
          job.revision,
          { ...details, role: "Second edit" },
          false,
        ),
      ]);
      assert.equal(
        simultaneous.filter(({ status }) => status === "fulfilled").length,
        1,
      );
      job = (await jobs.list(owner, false))[0];
      const history = await jobs.submission(owner, id, operation);
      assert.equal(history.role, details.role);
      assert.equal(history.description, details.description);
      assert.equal(
        history.document.content.summary,
        "Synthetic preserved experience.",
      );
      assert.equal("document" in job.submissions[0], false);
      await assert.rejects(
        jobs.submission(stranger, id, operation),
        /not found/,
      );
      const changedResume = await resumes.save(
        owner,
        saved.id,
        saved.draftRevision,
        "Changed CV",
        {
          ...saved.document,
          content: { ...saved.document.content, summary: "A later edit." },
        },
      );
      const current = await resumes.setArchived(
        owner,
        saved.id,
        true,
        changedResume.draftRevision,
      );
      assert.equal(
        (await jobs.submission(owner, id, operation)).checkpointId,
        checkpoint.id,
      );
      await resumes.deleteArchived(owner, saved.id, current.draftRevision);
      const preserved = await jobs.submission(owner, id, operation);
      assert.equal(preserved.checkpointId, null);
      assert.equal(preserved.checkpointOriginId, checkpoint.id);
      assert.equal(
        (
          await jobs.recordSubmission(
            owner,
            id,
            operation,
            checkpoint.id,
            job.revision,
          )
        ).submissions.length,
        1,
      );
      await assert.rejects(
        jobs.recordSubmission(owner, id, operation, randomUUID(), job.revision),
        /already used for another checkpoint/,
      );
      assert.deepEqual(preserved.document, history.document);
      assert.deepEqual(preserved.resolved, history.resolved);
      job = await jobs.update(
        owner,
        id,
        job.revision,
        { ...details, role: "Changed role" },
        true,
      );
      assert.deepEqual(await jobs.list(owner, false), []);
      assert.equal((await jobs.list(owner, true))[0].submissions.length, 1);
      await assert.rejects(
        jobs.recordSubmission(
          owner,
          id,
          randomUUID(),
          randomUUID(),
          job.revision,
        ),
        /changed elsewhere/,
      );
      await assert.rejects(
        jobs.update(owner, id, job.revision, details, true),
        /Restore this application/,
      );
      await assert.rejects(
        jobs.update(owner, id, job.revision, details, false),
        /Restore this application/,
      );
      job = await jobs.update(
        owner,
        id,
        job.revision,
        { ...details, role: "Changed role" },
        false,
      );
      assert.equal(job.submissions.length, 1);
      // Both formats must still export the recorded content after the source CV is gone.
      const controller = app.get(JobsController);
      const parser = app.get(ImportExtractionService);
      for (const format of ["pdf", "docx"]) {
        const file = await controller.download(
          { ownerId: owner },
          id,
          operation,
          format,
        );
        const chunks = [];
        for await (const chunk of file.getStream())
          chunks.push(Buffer.from(chunk));
        const text = await parser.extract({
          format,
          base64: Buffer.concat(chunks).toString("base64"),
        });
        assert.match(text.text, /Synthetic preserved experience/);
        assert.doesNotMatch(text.text, /A later edit/);
      }
      await assert.rejects(
        controller.download({ ownerId: stranger }, id, operation, "pdf"),
        /not found/,
      );
      await assert.rejects(
        controller.download({ ownerId: owner }, id, operation, "html"),
        /Choose PDF or DOCX/,
      );
      // New application flow attaches the selected saved CV in the same write,
      // without exposing or creating a named checkpoint.
      const { sampleContent } =
        await import("../dist/resume-layouts/demo-resume.js");
      const { defaultStyle } = await import("@ogma/contracts/resolve-resume");
      const { getResumeLayout } =
        await import("../dist/resume-layouts/layout-catalog.js");
      const directSource = await resumes.create(
        owner,
        randomUUID(),
        "Direct application resume",
      );
      await resumes.save(
        owner,
        directSource.id,
        directSource.draftRevision,
        directSource.title,
        {
          ...directSource.document,
          settings: {
            classic: {
              ...defaultStyle(getResumeLayout("classic")),
              workProjectTables: true,
            },
          },
          content: {
            ...linkedProjectContent(sampleContent),
            summary: "Direct application snapshot.",
            contact: {
              ...directSource.document.content.contact,
              firstName: "Alex",
              lastName: "Example",
            },
          },
        },
      );
      const directSaved = await resumes.get(owner, directSource.id);
      const selection = {
        id: directSaved.id,
        expectedRevision: directSaved.draftRevision,
      };
      const applicationDetails = {
        ...details,
        status: "applied",
        appliedOn: "2026-03-13",
        interviewRound: 0,
      };
      const applicationId = randomUUID();
      let application = await jobs.create(
        owner,
        applicationId,
        applicationDetails,
        selection,
      );
      assert.equal(application.appliedOn, "2026-03-13");
      assert.equal(application.submissions.length, 1);
      assert.equal(application.submissions[0].checkpointId, null);
      assert.equal(application.submissions[0].resumeId, directSaved.id);
      assert.equal(
        await db.resumeCheckpoint.count({
          where: { resumeId: directSaved.id },
        }),
        0,
      );
      assert.equal(
        (await jobs.create(owner, applicationId, applicationDetails, selection))
          .submissions.length,
        1,
      );
      await assert.rejects(
        jobs.create(owner, applicationId, applicationDetails, {
          ...selection,
          expectedRevision: selection.expectedRevision + 1,
        }),
        /already saved/,
      );
      const rejectedId = randomUUID();
      await assert.rejects(
        jobs.create(owner, rejectedId, applicationDetails, {
          ...selection,
          expectedRevision: selection.expectedRevision + 1,
        }),
        /selected resume changed/,
      );
      assert.equal(
        await db.job.findUnique({ where: { id: rejectedId } }),
        null,
      );
      const forbiddenId = randomUUID();
      await assert.rejects(
        jobs.create(stranger, forbiddenId, applicationDetails, selection),
        /resume not found/,
      );
      assert.equal(
        await db.job.findUnique({ where: { id: forbiddenId } }),
        null,
      );
      for (const [status, interviewRound] of [
        ["interviewing", 1],
        ["interviewing", 2],
        ["offer", 2],
      ])
        application = await jobs.update(
          owner,
          application.id,
          application.revision,
          { ...applicationDetails, status, interviewRound },
          false,
        );
      assert.deepEqual(
        application.statusHistory.map(({ status, interviewRound }) => [
          status,
          interviewRound,
        ]),
        [
          ["applied", 0],
          ["interviewing", 1],
          ["interviewing", 2],
          ["offer", 2],
        ],
      );
      const historyBeforeArchive = application.statusHistory;
      application = await jobs.update(
        owner,
        application.id,
        application.revision,
        { ...applicationDetails, status: "offer", interviewRound: 2 },
        true,
      );
      assert.deepEqual(application.statusHistory, historyBeforeArchive);
      assert(
        (await jobs.list(owner, "all")).some(({ id }) => id === application.id),
      );
      const currentSource = await resumes.get(owner, directSaved.id);
      assert.equal(
        (
          await resumes.setArchived(
            owner,
            currentSource.id,
            false,
            currentSource.draftRevision,
          )
        ).draftRevision,
        currentSource.draftRevision,
      );
      const archivedSource = await resumes.setArchived(
        owner,
        directSaved.id,
        true,
        currentSource.draftRevision,
      );
      assert.equal(
        (
          await resumes.setArchived(
            owner,
            directSaved.id,
            true,
            archivedSource.draftRevision,
          )
        ).draftRevision,
        archivedSource.draftRevision,
      );
      let restoredSource = await resumes.setArchived(
        owner,
        directSaved.id,
        false,
        archivedSource.draftRevision,
      );
      const rearchivedSource = await resumes.setArchived(
        owner,
        directSaved.id,
        true,
        restoredSource.draftRevision,
      );
      await assert.rejects(
        resumes.setArchived(
          owner,
          directSaved.id,
          false,
          archivedSource.draftRevision,
        ),
        /changed elsewhere/,
      );
      restoredSource = await resumes.setArchived(
        owner,
        directSaved.id,
        false,
        rearchivedSource.draftRevision,
      );
      await resumes.save(
        owner,
        directSaved.id,
        restoredSource.draftRevision,
        "Changed source",
        {
          ...directSaved.document,
          content: {
            ...directSaved.document.content,
            summary: "A later source edit.",
          },
        },
      );
      await assert.rejects(
        resumes.setArchived(
          owner,
          directSaved.id,
          true,
          restoredSource.draftRevision,
        ),
        /changed elsewhere/,
      );
      const latestSource = await resumes.get(owner, directSaved.id);
      const archivedAgain = await resumes.setArchived(
        owner,
        directSaved.id,
        true,
        latestSource.draftRevision,
      );
      await resumes.deleteArchived(
        owner,
        directSaved.id,
        archivedAgain.draftRevision,
      );
      const directSnapshot = await jobs.submission(
        owner,
        application.id,
        application.submissions[0].id,
      );
      assert.equal(directSnapshot.resumeId, null);
      assert.equal(
        (await jobs.create(owner, applicationId, applicationDetails, selection))
          .id,
        application.id,
      );
      assert.equal(
        (await jobs.create(owner, applicationId, applicationDetails, selection))
          .submissions.length,
        1,
      );
      await assert.rejects(
        jobs.create(owner, applicationId, applicationDetails, {
          ...selection,
          id: randomUUID(),
        }),
        /already saved/,
      );
      await assert.rejects(
        jobs.create(owner, applicationId, applicationDetails, {
          ...selection,
          expectedRevision: selection.expectedRevision + 1,
        }),
        /already saved/,
      );
      assert.equal(
        directSnapshot.resolved.content.experience[0].projects.length,
        100,
      );
      assert.equal(
        directSnapshot.resolved.content.experience[0].projects[50].description
          .content.length,
        301,
      );
      assert.equal(
        directSnapshot.document.content.summary,
        "Direct application snapshot.",
      );
      for (const format of ["pdf", "docx"]) {
        const file = await controller.download(
          { ownerId: owner },
          application.id,
          directSnapshot.id,
          format,
        );
        const chunks = [];
        for await (const chunk of file.getStream())
          chunks.push(Buffer.from(chunk));
        const extracted = await parser.extract({
          format,
          base64: Buffer.concat(chunks).toString("base64"),
        });
        assert.match(extracted.text, /Direct application snapshot/);
        assert.match(extracted.text, /Direct 49/);
        assert.match(extracted.text, /Linked 49/);
        assert.match(extracted.text, /Synthetic linked project evidence/);
        assert.match(extracted.text, /Final authored paragraph marker/);
        assert.doesNotMatch(extracted.text, /A later source edit/);
      }
      const { ResumeImportService } =
        await import("../dist/resumes/resume-import.service.js");
      const orderingSource = await resumes.create(
        owner,
        randomUUID(),
        "Ordering fixture",
      );
      const earlierSource = await resumes.save(
        owner,
        orderingSource.id,
        orderingSource.draftRevision,
        orderingSource.title,
        {
          ...orderingSource.document,
          content: {
            ...orderingSource.document.content,
            summary: "Earlier application resume.",
          },
        },
      );
      let ordered = await jobs.create(owner, randomUUID(), applicationDetails, {
        id: orderingSource.id,
        expectedRevision: earlierSource.draftRevision,
      });
      const earlierId = ordered.submissions[0].id;
      const laterSource = await resumes.save(
        owner,
        orderingSource.id,
        earlierSource.draftRevision,
        orderingSource.title,
        {
          ...orderingSource.document,
          content: {
            ...orderingSource.document.content,
            summary: "Latest application resume.",
          },
        },
      );
      ordered = await jobs.update(
        owner,
        ordered.id,
        ordered.revision,
        applicationDetails,
        false,
        { id: orderingSource.id, expectedRevision: laterSource.draftRevision },
      );
      const laterId = ordered.submissions[0].id;
      const tiedTime = new Date("2026-03-13T12:00:00.000Z");
      const earlierSortedId = "00000000-0000-4000-8000-000000000001";
      const laterSortedId = "ffffffff-ffff-4fff-bfff-ffffffffffff";
      await db.jobSubmission.update({
        where: { id: earlierId },
        data: { id: earlierSortedId, createdAt: tiedTime },
      });
      await db.jobSubmission.update({
        where: { id: laterId },
        data: { id: laterSortedId, createdAt: tiedTime },
      });
      const tied = (await jobs.list(owner, "all")).find(
        (row) => row.id === ordered.id,
      );
      assert.deepEqual(
        tied.submissions.map((row) => row.id),
        [laterSortedId, earlierSortedId],
      );
      assert.equal(
        (await jobs.submission(owner, ordered.id, tied.submissions[0].id))
          .document.content.summary,
        "Latest application resume.",
      );
      // Delete is owner-scoped, revision-checked and only available for archived applications.
      await assert.rejects(
        jobs.deleteArchived(owner, ordered.id, ordered.revision),
        /Archive this application/,
      );
      await jobs.deleteArchived(stranger, ordered.id, ordered.revision);
      assert.ok(await db.job.findUnique({ where: { id: ordered.id } }));
      const archivedForDelete = await jobs.update(
        owner,
        ordered.id,
        ordered.revision,
        jobDetailsSchema.parse(ordered),
        true,
      );
      await assert.rejects(
        jobs.deleteArchived(owner, ordered.id, ordered.revision),
        /Archive this application/,
      );
      await jobs.deleteArchived(owner, ordered.id, archivedForDelete.revision);
      assert.equal(
        await db.job.findUnique({ where: { id: ordered.id } }),
        null,
      );
      assert.equal(
        await db.jobSubmission.count({ where: { jobId: ordered.id } }),
        0,
      );
      await jobs.deleteArchived(owner, ordered.id, archivedForDelete.revision);
      const legacyDetails = {
        ...details,
        status: "interviewing",
        appliedOn: null,
        interviewRound: 0,
      };
      const legacy = await jobs.create(owner, randomUUID(), legacyDetails);
      await db.job.update({
        where: { id: legacy.id },
        data: { statusHistory: [] },
      });
      const legacyOffer = await jobs.update(
        owner,
        legacy.id,
        legacy.revision,
        { ...legacyDetails, status: "offer" },
        false,
      );
      assert.deepEqual(legacyOffer.statusHistory[0], {
        status: "interviewing",
        interviewRound: 0,
        occurredAt: null,
      });
      assert.equal(typeof legacyOffer.statusHistory[1].occurredAt, "string");
      const { applicationPath } = await import("@ogma/contracts/job-progress");
      assert.deepEqual(applicationPath(legacyOffer), [
        "applied",
        "interview:0",
        "offer",
      ]);
      const duplicateEntryId = randomUUID();
      const duplicateContent = {
        kind: "skills",
        fields: { name: "Synthetic duplicate import" },
      };
      await db.libraryEntry.create({
        data: {
          id: duplicateEntryId,
          ownerId: owner,
          kind: "skills",
          revisions: { create: { revision: 1, content: duplicateContent } },
        },
      });
      const rejectedImportId = randomUUID();
      await assert.rejects(
        app
          .get(ResumeImportService)
          .commit(
            owner,
            rejectedImportId,
            "Synthetic rejected import",
            directSaved.document,
            [{ id: duplicateEntryId, content: duplicateContent }],
          ),
        (error) =>
          error.getStatus() === 409 &&
          /Import the CV without adding Library entries/.test(error.message),
      );
      assert.equal(
        await db.resume.findUnique({ where: { id: rejectedImportId } }),
        null,
      );
    } catch (failure) {
      testFailed = true;
      throw failure;
    } finally {
      try {
        if (app) {
          const { DatabaseService } =
            await import("../dist/database/database.service.js");
          const db = app.get(DatabaseService);
          try {
            await db.job.deleteMany({ where: { ownerId: { in: owners } } });
            await db.resume.deleteMany({ where: { ownerId: { in: owners } } });
            await db.libraryEntry.deleteMany({
              where: { ownerId: { in: owners } },
            });
            await db.owner.deleteMany({ where: { id: { in: owners } } });
          } finally {
            await app.close();
          }
        }
      } catch (cleanupFailure) {
        if (testFailed)
          context.diagnostic(
            "Job fixture cleanup also failed after the test failure.",
          );
        else cleanupFailures.push(cleanupFailure);
      } finally {
        if (previous === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = previous;
      }
    }
    if (cleanupFailures.length) throw cleanupFailures[0];
  },
);
