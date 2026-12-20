import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { URL } from "node:url";
import {
  jobDetailsSchema,
  jobDocumentTitle,
  jobPdfName,
} from "@ogma/contracts/jobs";

const database = process.env.OGMA_JOBS_VERIFICATION_URL;
const details = jobDetailsSchema.parse({
  company: "Synthetic Northstar",
  role: "Backend engineer",
  description: "Develop REST APIs with Node.js. Maintain PostgreSQL.",
  postingUrl: "",
  status: "saved",
});
const summary =
  "I worked on various things including a REST API for inventory tracking with Node.js and PostgreSQL.";
const neighbor = "I also maintain accessibility documentation.";
const after =
  "Built an inventory tracking REST API using Node.js and PostgreSQL.";
const status = (code) => (error) => error.getStatus() === code;

async function fixture(work, initialSummary = summary) {
  const url = new URL(database);
  assert.match(url.pathname, /^\/ogma_m5_[a-z0-9_]+$/u);
  const old = process.env.DATABASE_URL;
  process.env.DATABASE_URL = url.href;
  let app, db;
  const owners = [];
  try {
    const { NestFactory } = await import("@nestjs/core");
    const { AppModule } = await import("../dist/app.module.js");
    const { DatabaseService } =
      await import("../dist/database/database.service.js");
    const { JobsService } = await import("../dist/jobs/jobs.service.js");
    const { JobToolsController } =
      await import("../dist/jobs/job-tools.controller.js");
    const { ResumesService } =
      await import("../dist/resumes/resumes.service.js");
    const { ResumesModule } = await import("../dist/resumes/resumes.module.js");
    const { ResumeAnalysisAiService } =
      await import("../dist/resumes/ai/resume-analysis-ai.service.js");
    app = await NestFactory.createApplicationContext(AppModule, {
      logger: false,
      abortOnError: false,
    });
    db = app.get(DatabaseService);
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
    const [ownerId, stranger] = owners;
    const tools = app.get(JobToolsController);
    assert.notEqual(
      tools.ai,
      app.select(ResumesModule).get(ResumeAnalysisAiService, { strict: true }),
    );
    const jobs = app.get(JobsService);
    const resumes = app.get(ResumesService);
    const cv = await resumes.create(ownerId, randomUUID(), "Synthetic CV");
    await resumes.save(ownerId, cv.id, cv.draftRevision, cv.title, {
      ...cv.document,
      content: { ...cv.document.content, summary: initialSummary },
    });
    const id = randomUUID();
    await jobs.create(ownerId, id, details);
    const read = () => tools.read({ ownerId }, id);
    const run = async (action, options = {}) => {
      const current = await read();
      const body = {
        action,
        token: current.token,
        ...(action === "compare" && {
          comparisonIds: current.comparisonCandidates.map((c) => c.id),
        }),
        ...(action === "attach" && { attemptId: randomUUID() }),
        ...options,
      };
      const approval = ["compare", "letter", "tailor"].includes(action)
        ? await tools.consent({ ownerId }, id, body)
        : undefined;
      return tools.run({ ownerId }, id, { ...body, ...approval });
    };
    await work({
      read,
      run,
      id,
      tools,
      db,
      ownerId,
      stranger,
      source: cv.id,
      ai: tools.ai,
      jobs,
      resumes,
    });
  } finally {
    try {
      if (db && owners.length) {
        await db.job.deleteMany({ where: { ownerId: { in: owners } } });
        await db.resume.deleteMany({ where: { ownerId: { in: owners } } });
        await db.libraryEntry.deleteMany({
          where: { ownerId: { in: owners } },
        });
        await db.owner.deleteMany({ where: { id: { in: owners } } });
      }
    } finally {
      if (old === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = old;
      await app?.close();
    }
  }
}

test("company names stay readable and PDF downloads remain distinct", () => {
  assert.equal(jobDocumentTitle("Frontend", "Northstar"), "Frontend-Northstar");
  assert.equal(
    jobDocumentTitle("Frontend-Northstar", "Northstar"),
    "Frontend-Northstar",
  );
  assert.equal(jobDocumentTitle("Frontend", ""), "Frontend");
  const long = jobDocumentTitle("A".repeat(80), "B".repeat(120));
  assert.ok(long.length <= 80 && long.includes("A-B"));
  assert.equal(jobDocumentTitle(long, "B".repeat(120)), long);
  assert.equal(jobPdfName("Frontend-A/B", false), "Frontend-A-B.pdf");
  assert.equal(
    jobPdfName("Frontend-A/B", true),
    "Frontend-A-B-Cover-Letter.pdf",
  );
});

test(
  "AI consent binds the comparison and each drafting request to its own payload",
  { skip: !database },
  async () => {
    await fixture(async ({ ai, id, ownerId, read, resumes, source, tools }) => {
      const request = { ownerId };
      const other = await resumes.create(ownerId, randomUUID(), "Other CV");
      let calls = 0;
      ai.structuredResponse = async (_, __, ___, name) => {
        calls++;
        return name === "job_fit"
          ? {
              edits: [],
              requirements: [0, 1].map((passage) => ({
                passage,
                required: true,
                results: { cv1: "M0" },
              })),
            }
          : { text: "Thanks for considering my application." };
      };
      const comparison = { action: "compare", token: (await read()).token };
      await assert.rejects(tools.consent(request, id, comparison), status(400));
      const reviewed = { ...comparison, comparisonIds: [source] };
      await assert.rejects(tools.run(request, id, reviewed), status(409));
      const approved = await tools.consent(request, id, reviewed);
      await assert.rejects(
        tools.run(request, id, { ...comparison, ...approved }),
        status(409),
      );
      await assert.rejects(
        tools.run(request, id, {
          ...reviewed,
          ...approved,
          comparisonIds: [source, other.id],
        }),
        status(409),
      );
      assert.equal(calls, 0);
      await tools.run(request, id, { ...reviewed, ...approved });
      const letter = {
        action: "letter",
        source,
        token: (await read()).token,
        text: "Dear team,\n\nThank you.",
        passage: 1,
        instructions: "Make this concise.",
      };
      await assert.rejects(
        tools.run(request, id, { ...letter, ...approved }),
        status(409),
      );
      const letterApproval = await tools.consent(request, id, letter);
      for (const change of [
        { action: "tailor" },
        { source: other.id },
        { passage: 0 },
        { instructions: "Use a different tone." },
        { text: "A different draft." },
      ])
        await assert.rejects(
          tools.run(request, id, { ...letter, ...change, ...letterApproval }),
          status(409),
        );
      assert.equal(calls, 1);
      await tools.run(request, id, { ...letter, ...letterApproval });
      assert.equal(calls, 2);
    });
  },
);

test(
  "tailoring and refinement reject stale letter evidence before contacting the provider",
  { skip: !database },
  async () => {
    const { ContentLibraryService } =
      await import("../dist/content-library/content-library.service.js");
    await fixture(async ({ ai, db, id, ownerId, read, run, source, tools }) => {
      const request = { ownerId };
      const library = new ContentLibraryService(db);
      const entryId = randomUUID();
      const skills = (name) => ({
        kind: "skills",
        fields: { category: "Tools" },
        skills: [{ id: randomUUID(), name, level: "" }],
      });
      await library.create(ownerId, entryId, skills("React"));
      await db.resume.update({
        where: { id: source },
        data: { archivedAt: new Date() },
      });
      const letter = await run("saveLetter", {
        source: "profile",
        text: "Reviewed letter.",
      });
      await db.resume.update({
        where: { id: source },
        data: { archivedAt: null },
      });
      const body = {
        action: "tailor",
        source: letter.id,
        token: (await read()).token,
      };
      const approval = await tools.consent(request, id, body);
      const refinement = {
        ...body,
        action: "letter",
        text: letter.text,
        instructions: "Make it concise.",
      };
      const refinementApproval = await tools.consent(request, id, refinement);
      let providerCalls = 0;
      ai.structuredResponse = async () => {
        providerCalls++;
        return { text: "Revised letter." };
      };
      const paused = db.$extends({
        query: {
          resume: {
            async findMany({ args, query }) {
              if (args.select?.draftRevision)
                await library.update(ownerId, entryId, 1, skills("Vue"));
              return query(args);
            },
          },
        },
      });
      const controller = new tools.constructor(paused, ai, tools.documents);
      await assert.rejects(
        controller.run(request, id, {
          ...body,
          action: "saveLetter",
          text: "Manual edit.",
        }),
        status(409),
      );
      assert.equal((await read()).token, body.token);
      await assert.rejects(tools.consent(request, id, body), status(409));
      await assert.rejects(
        tools.run(request, id, { ...body, ...approval }),
        status(409),
      );
      await assert.rejects(tools.consent(request, id, refinement), status(409));
      await assert.rejects(
        tools.run(request, id, { ...refinement, ...refinementApproval }),
        status(409),
      );
      assert.equal(providerCalls, 0);
      await assert.rejects(
        run("saveLetter", { source: letter.id, text: "Manual edit." }),
        status(409),
      );
    });
  },
);

test(
  "job tools preserve revisions, isolate owners and save an independent CV on approval",
  { skip: !database, timeout: 60000 },
  async () => {
    await fixture(
      async ({
        read,
        run,
        id,
        tools,
        db,
        ownerId,
        stranger,
        source,
        ai,
        jobs,
        resumes,
      }) => {
        const initial = await read();
        await assert.rejects(
          tools.read({ ownerId: stranger }, id),
          status(404),
        );
        await assert.rejects(
          tools.run({ ownerId: stranger }, id, {
            action: "compare",
            token: initial.token,
          }),
          status(404),
        );
        await assert.rejects(
          run("letter", { source: randomUUID() }),
          status(404),
        );
        ai.structuredResponse = async () => ({
          edits: [],
          requirements: [
            {
              passage: 999,
              required: true,
              results: { cv1: "M0" },
            },
          ],
        });
        await assert.rejects(run("compare"), (error) => {
          assert.equal(error.getStatus(), 503);
          assert.deepEqual(error.getResponse(), {
            issue: { code: "invalid-response" },
          });
          return true;
        });
        assert.equal((await read()).history.length, 0);
        ai.structuredResponse = async () => ({
          changes: [{ index: 0, after: "Built 50 inventory APIs." }],
        });
        await assert.rejects(run("tailor", { source }), status(400));
        await assert.rejects(
          run("saveTailor", {
            source,
            changes: [
              { index: 0, before: summary, after: "Built 50 inventory APIs." },
            ],
          }),
          status(400),
        );
        const draftText = "Dear team,\n\nThank you.\n\nRegards,";
        ai.structuredResponse = async () => ({
          text: "Changed.\r\n \r\nExtra paragraph.",
        });
        await assert.rejects(
          run("letter", { source, text: draftText, passage: 1 }),
          status(503),
        );
        assert.equal(
          (await run("letter", { source, text: draftText })).text,
          "Changed.\r\n \r\nExtra paragraph.",
        );
        assert.equal((await read()).history.length, 0);
        const calls = [];
        ai.structuredResponse = async (_, input, schema, name) => {
          calls.push(name);
          if (name === "job_fit")
            return {
              edits: [],
              requirements: [0, 1].map((passage) => ({
                passage,
                required: true,
                results: { cv1: "M0" },
              })),
            };
          if (name === "job_tailor") return { changes: [{ index: 0, after }] };
          if (name === "cover_letter")
            return {
              text: "Dear team,\n\nI built an inventory tracking REST API.\n\nRegards,",
            };
          throw new Error("Unexpected provider operation");
        };
        const match = await run("compare");
        assert.equal(match.candidates[0].recommended, true);
        assert.equal((await run("compare")).id, match.id);
        await assert.rejects(
          run("tailor", { source, token: initial.token }),
          status(409),
        );
        const { changes } = await run("tailor", { source });
        assert.deepEqual(changes, [{ index: 0, before: summary, after }]);
        await assert.rejects(
          run("saveTailor", {
            source,
            changes: [{ ...changes[0], before: "changed" }],
          }),
          status(409),
        );
        assert.equal(await db.resume.count({ where: { ownerId } }), 1);
        const approvalToken = (await read()).token;
        const saved = await run("saveTailor", { source, changes });
        assert.equal(saved.title, "Synthetic CV-Synthetic Northstar");
        assert.equal(await db.resume.count({ where: { ownerId } }), 2);
        const approved = await resumes.get(ownerId, saved.resumeId);
        assert.equal(approved.title, saved.title);
        assert.equal(approved.document.content.summary, after + " " + neighbor);
        await assert.rejects(
          run("saveTailor", { source, changes, token: approvalToken }),
          status(409),
        );
        const draft = { source: saved.id };
        const { text } = await run("letter", draft);
        const token = (await read()).token;
        const first = await run("saveLetter", { ...draft, text });
        assert.equal(first.title, saved.title);
        await assert.rejects(
          run("saveLetter", { ...draft, text, token }),
          status(409),
        );
        await run("saveLetter", {
          ...draft,
          text: text.replace("team", "team at Northstar"),
        });
        const attached = await run("attach", draft);
        const copy = await run("copy", draft);
        assert.equal(copy.id, saved.resumeId);
        assert.notEqual(copy.id, saved.id);
        assert.equal((await run("copy", draft)).id, copy.id);
        assert.equal(await db.resume.count({ where: { ownerId } }), 2);
        assert.equal(
          (await db.resume.findUniqueOrThrow({ where: { id: source } }))
            .document.content.summary,
          summary + " " + neighbor,
        );
        assert.equal(
          (
            await db.jobSubmission.findUniqueOrThrow({
              where: { id: attached.id },
            })
          ).document.content.summary,
          after + " " + neighbor,
        );
        const beforeEdit = await read();
        assert.equal(
          beforeEdit.history.find((m) => m.id === saved.id).stale,
          false,
        );
        const original = await resumes.get(ownerId, source);
        await resumes.save(
          ownerId,
          source,
          original.draftRevision,
          original.title,
          {
            ...original.document,
            content: { ...original.document.content, summary: neighbor },
          },
        );
        await assert.rejects(
          run("saveTailor", { source, changes, token: beforeEdit.token }),
          status(409),
        );
        const latest = await read();
        assert.equal(latest.history.find((m) => m.id === saved.id).stale, true);
        assert.equal(
          latest.history.find((m) => m.id === first.id).stale,
          false,
        );
        assert.equal(
          new Set(latest.candidates.map((c) => c.id)).size,
          latest.candidates.length,
        );
        assert.equal(latest.history.find((m) => m.id === first.id).text, text);
        assert.equal(latest.history.find((m) => m.id === match.id).stale, true);
        assert.deepEqual(calls, ["job_fit", "job_tailor", "cover_letter"]);
        const [job] = await jobs.list(ownerId, false);
        await jobs.update(
          ownerId,
          id,
          job.revision,
          { ...details, description: "Different role." },
          false,
        );
        await assert.rejects(
          run("saveLetter", { ...draft, text, token: latest.token }),
          status(409),
        );
        assert.ok((await read()).history.every((m) => m.stale));
      },
      summary + " " + neighbor,
    );
  },
);

test(
  "no recommendation uses reviewed Library evidence, with no CV writes until approval",
  { skip: !database },
  async () => {
    await fixture(
      async ({
        ownerId,
        stranger,
        db,
        read,
        run,
        ai,
        source,
        resumes,
        id,
        tools,
      }) => {
        const add = async (owner, name) =>
          db.libraryEntry.create({
            data: {
              id: randomUUID(),
              ownerId: owner,
              kind: "skills",
              revisions: {
                create: {
                  revision: 1,
                  content: {
                    kind: "skills",
                    fields: { category: "Toolkit" },
                    skills: [{ id: randomUUID(), name, level: "" }],
                  },
                },
              },
            },
          });
        const node = await add(ownerId, "Node.js");
        await add(stranger, "PrivateSkill");
        await add(ownerId, "UnrelatedSkill");
        const count = () => db.resume.count({ where: { ownerId } });
        ai.structuredResponse = async (_, input, schema, name) => {
          if (name === "job_fit")
            return {
              requirements: [0, 1].map((passage) => ({
                passage,
                required: true,
                results: { cv1: "-" },
              })),
              edits: [],
            };
          assert.ok(!JSON.stringify(input).includes("PrivateSkill"));
          if (name === "cover_letter")
            return { text: "Dear team,\n\nI use Node.js.\n\nRegards," };
          assert.equal(name, "job_profile");
          const selected = input.entries
            .filter((e) => e.lines.some((l) => l.includes("Node.js")))
            .map((e) => e.index);
          assert.equal(selected.length, 1);
          return { summary: "I work with Node.js.", selected };
        };
        assert.equal((await read()).profile, undefined);
        await run("compare");
        const initial = await read();
        assert.ok(initial.profile.lines.some((l) => l.includes("Node.js")));
        assert.ok(
          !initial.profile.lines.some((l) => l.includes("PrivateSkill")),
        );
        const draft = { source: "profile" };
        const { text } = await run("letter", draft);
        const letter = await run("saveLetter", { ...draft, text });
        const proposal = await run("tailor", draft);
        assert.ok(!proposal.included.some((l) => l.includes("UnrelatedSkill")));
        await assert.rejects(
          run("saveTailor", {
            ...draft,
            ...proposal,
            changes: [
              { ...proposal.changes[0], after: "I work with UnrelatedSkill." },
            ],
          }),
          status(400),
        );
        assert.equal(await count(), 1);
        await assert.rejects(
          run("saveTailor", { ...draft, ...proposal, selected: [99] }),
          status(400),
        );
        const before = await read();
        assert.equal(
          before.history.find((m) => m.id === letter.id).stale,
          false,
        );
        await add(ownerId, "React");
        assert.equal(
          (await read()).history.find((m) => m.id === letter.id).stale,
          true,
        );
        await assert.rejects(
          run("saveTailor", { ...draft, ...proposal, token: before.token }),
          status(409),
        );
        const updated = await run("tailor", draft);
        const currentLetter = await run("saveLetter", { ...draft, text });
        const saved = await run("saveTailor", { ...draft, ...updated });
        assert.equal(await count(), 2);
        const copy = await resumes.get(ownerId, saved.resumeId);
        assert.equal(copy.document.content.summary, "I work with Node.js.");
        assert.equal(copy.document.content.targetTitle, details.role);
        const hiddenProfile = await read();
        assert.equal(hiddenProfile.profile, undefined);
        assert.equal(
          hiddenProfile.history.find((m) => m.id === currentLetter.id).stale,
          false,
        );
        assert.equal(
          hiddenProfile.history.find((m) => m.id === saved.id).stale,
          false,
        );
        const { ContentLibraryService } =
          await import("../dist/content-library/content-library.service.js");
        const library = new ContentLibraryService(db);
        const beforeAttachment = await db.job.findUniqueOrThrow({
          where: { id },
        });
        const editedDuringAttach = db.$extends({
          query: {
            job: {
              async updateMany({ args, query }) {
                await library.archive(
                  ownerId,
                  node.id,
                  node.currentRevision,
                  true,
                  node.archiveToken,
                );
                return query(args);
              },
            },
          },
        });
        const controller = new tools.constructor(
          editedDuringAttach,
          ai,
          tools.documents,
        );
        const attachment = {
          action: "attach",
          attemptId: randomUUID(),
          source: saved.id,
          token: hiddenProfile.token,
        };
        await assert.rejects(
          controller.run({ ownerId }, id, attachment),
          status(409),
        );
        const { history, token } = await read();
        assert.equal(token, hiddenProfile.token);
        await assert.rejects(
          tools.run({ ownerId }, id, attachment),
          status(409),
        );
        assert.equal(await db.jobSubmission.count({ where: { jobId: id } }), 0);
        assert.equal(
          (await db.job.findUniqueOrThrow({ where: { id } })).revision,
          beforeAttachment.revision,
        );
        assert.equal(history.find((m) => m.id === saved.id).stale, true);
        assert.equal(
          history.find((m) => m.id === currentLetter.id).stale,
          true,
        );
        assert.equal(history.find((m) => m.id === currentLetter.id).text, text);
        const { ImportExtractionService } =
          await import("../dist/imports/import-extraction.service.js");
        const parser = new ImportExtractionService();
        for (const [action, material, expected] of [
          ["pdf", currentLetter, /I use Node\.js\./u],
          ["resume", saved, /I work with Node\.js\./u],
        ]) {
          const file = await run(action, { source: material.id });
          const bytes = Buffer.concat(await Array.fromAsync(file.getStream()));
          const result = await parser.extract({
            format: "pdf",
            base64: bytes.toString("base64"),
          });
          assert.match(result.text.replace(/\s+/gu, " "), expected);
        }
        assert.equal(
          (await resumes.get(ownerId, source)).document.content.summary,
          summary,
        );
      },
    );
  },
);

test(
  "profile selection excludes pinned rows before applying capacity and ignores unrelated revision payloads",
  { skip: !database },
  async () => {
    const { profileRows, jobProfile } =
      await import("../dist/jobs/job-profile.js");
    const { blankDocument } =
      await import("../dist/resumes/resumes.service.js");
    await fixture(async ({ db, ownerId }) => {
      const base = globalThis.structuredClone(blankDocument);
      base.content.skills = Array.from({ length: 49 }, () => ({
        id: randomUUID(),
        category: "Tools",
        skills: [],
      }));
      const pinned = randomUUID(),
        eligible = randomUUID();
      const valid = {
        kind: "skills",
        fields: { category: "Toolkit" },
        skills: [{ id: randomUUID(), name: "Python", level: "" }],
      };
      base.librarySources = [
        {
          libraryId: pinned,
          entryId: base.content.skills[0].id,
          revision: 1,
          content: valid,
        },
      ];
      for (const [index, id] of [pinned, eligible, randomUUID()].entries()) {
        await db.libraryEntry.create({
          data: {
            id,
            ownerId,
            kind: "skills",
            updatedAt: new Date(2026, 1, 3 - index),
            revisions: {
              create: { revision: 1, content: id === eligible ? valid : {} },
            },
          },
        });
      }
      const rows = await profileRows(db, ownerId, base);
      assert.deepEqual(
        rows.map(({ id, currentRevision }) => ({ id, currentRevision })),
        [{ id: eligible, currentRevision: 1 }],
      );
      const cv = await jobProfile(db, rows, base);
      assert.equal(cv.document.content.skills.length, 50);
      assert.equal(cv.document.content.skills.at(-1).id, eligible);
    });
  },
);

test(
  "Library alone can supply the first resume and a standalone letter",
  { skip: !database },
  async () => {
    await fixture(async ({ db, ownerId, read, run, ai, source, resumes }) => {
      await db.resume.delete({ where: { id: source, ownerId } });
      assert.equal((await read()).profile, undefined);
      for (const content of [
        {
          kind: "personal",
          fields: {
            firstName: "Example",
            lastName: "Person",
            email: "contact@example.org",
          },
        },
        {
          kind: "skills",
          fields: { category: "Database" },
          skills: [{ id: randomUUID(), name: "PostgreSQL", level: "" }],
        },
      ])
        await db.libraryEntry.create({
          data: {
            ownerId,
            id: randomUUID(),
            kind: content.kind,
            revisions: { create: { revision: 1, content } },
          },
        });
      const data = await read();
      assert.equal(data.candidates.length, 0);
      assert.deepEqual(data.profile.lines, ["Database · PostgreSQL"]);
      ai.structuredResponse = async (_, input, schema, name) => {
        assert.ok(!JSON.stringify(input).includes("contact@example.org"));
        if (name === "cover_letter")
          return { text: "Dear team,\n\nI use PostgreSQL.\n\nRegards," };
        assert.equal(name, "job_profile");
        return {
          summary: "Database skills include PostgreSQL.",
          selected: [0],
        };
      };
      const draft = { source: "profile" };
      const { text } = await run("letter", draft);
      await run("saveLetter", { ...draft, text });
      const proposal = await run("tailor", draft);
      assert.equal(await db.resume.count({ where: { ownerId } }), 0);
      const saved = await run("saveTailor", { ...draft, ...proposal });
      const first = await resumes.get(ownerId, saved.resumeId);
      assert.equal(first.document.content.contact.firstName, "Example");
      assert.equal(
        first.document.content.skills[0].skills[0].name,
        "PostgreSQL",
      );
      assert.equal(first.document.librarySources.length, 2);
    });
  },
);

test(
  "writes reject recreated CV and Library sources and stale letter parents",
  { skip: !database },
  async () => {
    const { workspace, record } = await import("../dist/jobs/job-materials.js");
    await fixture(async ({ db, id, ownerId, source, run, read, ai }) => {
      const config = ai.configuration();
      const snapshot = () => workspace(db, ownerId, id, config);
      const cv = await db.resume.findUniqueOrThrow({ where: { id: source } });
      const original = await snapshot();
      await db.resume.delete({ where: { id: source } });
      await db.resume.create({
        data: {
          ...cv,
          document: {
            ...cv.document,
            content: { ...cv.document.content, summary: "A different CV." },
          },
        },
      });
      const letter = { kind: "letter", source, title: "Letter", text: "Draft" };
      await assert.rejects(
        record(db, original, config, cv.document, letter),
        status(409),
      );
      const saved = await run("saveLetter", letter);
      assert.equal((await read()).history[0].stale, false);
      const savedSource = await db.resume.findUniqueOrThrow({
        where: { id: source },
      });
      await db.resume.delete({ where: { id: source } });
      await db.resume.create({
        data: {
          ...savedSource,
          createdAt: new Date(savedSource.createdAt.getTime() + 1),
        },
      });
      assert.equal((await read()).history[0].stale, true);
      await db.resume.delete({ where: { id: source } });

      const entry = {
        id: randomUUID(),
        ownerId,
        kind: "skills",
        createdAt: new Date(2026, 0, 1),
      };
      const addSkill = (name) =>
        db.libraryEntry.create({
          data: {
            ...entry,
            revisions: {
              create: {
                revision: 1,
                content: {
                  kind: "skills",
                  fields: { category: "Tools" },
                  skills: [{ id: randomUUID(), name, level: "" }],
                },
              },
            },
          },
        });
      await addSkill("React");
      const before = await snapshot();
      await db.libraryEntry.delete({ where: { id: entry.id } });
      await addSkill("PostgreSQL");
      await assert.rejects(
        record(db, before, config, before.sources.get("profile").document, {
          ...letter,
          source: "profile",
        }),
        status(409),
      );
      assert.notEqual((await read()).token, before.view.token);
      await assert.rejects(
        run("saveLetter", {
          source: saved.id,
          token: before.view.token,
          text: "Updated from the stored CV.",
        }),
        status(409),
      );
      assert.equal((await read()).history[0].stale, true);
    });
  },
);

test(
  "material validation rejects a job recreated with the same details and revision",
  { skip: !database },
  async () => {
    const { workspace, record } = await import("../dist/jobs/job-materials.js");
    await fixture(async ({ db, id, ownerId, source, ai }) => {
      const config = ai.configuration();
      const snapshot = await workspace(db, ownerId, id, config);
      const original = await db.job.findUniqueOrThrow({ where: { id } });
      const { creationId, ...data } = original;
      const document = snapshot.sources.get(source).document;
      const letter = { kind: "letter", source, title: "Letter", text: "Draft" };
      await db.job.delete({ where: { id } });
      const replacement = await db.job.create({ data });
      assert.notEqual(replacement.creationId, creationId);
      const current = await workspace(db, ownerId, id, config);
      assert.notEqual(current.view.token, snapshot.view.token);
      await assert.rejects(
        record(db, snapshot, config, document, letter),
        status(409),
      );
      assert.equal(
        (await record(db, current, config, document, letter)).version,
        1,
      );
    });
  },
);

test(
  "attachment rejects a replacement job after loading the draft",
  { skip: !database },
  async () => {
    await fixture(async ({ db, id, ownerId, source, ai, tools, read }) => {
      const { record, workspace } =
        await import("../dist/jobs/job-materials.js");
      const config = ai.configuration();
      const original = await workspace(db, ownerId, id, config);
      const draft = await record(
        db,
        original,
        config,
        original.sources.get(source).document,
        {
          kind: "tailor",
          source,
          title: "Tailored CV",
        },
      );
      const { creationId, ...job } = await db.job.findUniqueOrThrow({
        where: { id },
      });
      const paused = db.$extends({
        query: {
          job: {
            async updateMany({ args, query }) {
              await db.job.delete({ where: { id } });
              const replacement = await db.job.create({ data: job });
              assert.notEqual(replacement.creationId, creationId);
              return query(args);
            },
          },
        },
      });
      const controller = new tools.constructor(paused, ai, tools.documents);
      await assert.rejects(
        controller.run({ ownerId }, id, {
          action: "attach",
          attemptId: randomUUID(),
          source: draft.id,
          token: (await read()).token,
        }),
        status(409),
      );
      assert.equal(await db.jobSubmission.count({ where: { jobId: id } }), 0);
    });
  },
);

test(
  "tailored attachment retries return the original submission",
  { skip: !database },
  async () => {
    await fixture(async ({ db, id, ownerId, read, run, source, tools }) => {
      const proposal = {
        source,
        changes: [{ index: 0, before: summary, after }],
      };
      const draft = await run("saveTailor", proposal);
      const other = await run("saveTailor", proposal);
      const token = (await read()).token;
      const request = { ownerId };
      const attempt = {
        action: "attach",
        source: draft.id,
        token,
        attemptId: draft.id,
      };
      const bothLookups = Promise.withResolvers();
      let initialLookups = 0;
      const affected = [];
      const paused = db.$extends({
        query: {
          jobSubmission: {
            async findUnique({ args, query }) {
              const result = await query(args);
              if (args.where.jobId_attemptId && initialLookups < 2) {
                assert.equal(result, null);
                if (++initialLookups === 2) bothLookups.resolve();
                await bothLookups.promise;
              }
              return result;
            },
          },
          job: {
            async updateMany({ args, query }) {
              const result = await query(args);
              affected.push(result.count);
              return result;
            },
          },
        },
      });
      const concurrent = new tools.constructor(
        paused,
        tools.ai,
        tools.documents,
      );
      const [first, retry] = await Promise.all([
        concurrent.run(request, id, attempt),
        concurrent.run(request, id, attempt),
      ]);
      assert.equal(initialLookups, 2);
      assert.deepEqual(affected.toSorted(), [0, 1]);
      assert.notEqual(first.id, draft.id);
      assert.deepEqual(retry, first);
      assert.deepEqual(await tools.run(request, id, attempt), first);
      await assert.rejects(
        run("attach", { source: other.id, attemptId: attempt.attemptId }),
        status(409),
      );
      assert.equal(await db.jobSubmission.count({ where: { jobId: id } }), 1);
      const later = await run("attach", { source: draft.id });
      assert.notEqual(later.id, first.id);
      assert.equal(await db.jobSubmission.count({ where: { jobId: id } }), 2);
    });
  },
);

test(
  "upgraded copies without provenance require explicit recovery",
  { skip: !database },
  async () => {
    await fixture(async ({ db, ownerId, read, run, source }) => {
      const migration = await readFile(
        new URL(
          "../prisma/migrations/20261219120000_resume_creation_id/migration.sql",
          import.meta.url,
        ),
        "utf8",
      );
      for (const linked of [true, false]) {
        const draft = await run("saveTailor", {
          source,
          changes: [{ index: 0, before: summary, after }],
        });
        const original = await db.resume.findUniqueOrThrow({
          where: { id: draft.resumeId },
        });
        await db.$transaction(async (tx) => {
          // Run the real migration on a pre-existing copy in a session-local table.
          await tx.$executeRaw`CREATE TEMP TABLE resumes (id uuid PRIMARY KEY) ON COMMIT DROP`;
          await tx.$executeRaw`INSERT INTO pg_temp.resumes (id) VALUES (${original.id}::uuid)`;
          await tx.$executeRawUnsafe(migration);
          const [upgraded] =
            await tx.$queryRaw`SELECT creation_id FROM pg_temp.resumes`;
          await tx.resume.update({
            where: { id: original.id },
            data: { creationId: upgraded.creation_id },
          });
          const { payload } = await tx.jobMaterial.findUniqueOrThrow({
            where: { id: draft.id },
          });
          delete payload.copyCreationId;
          if (!linked) delete payload.view.resumeId;
          await tx.jobMaterial.update({
            where: { id: draft.id },
            data: { payload },
          });
        });
        assert.equal(
          (await read()).history.find((m) => m.id === draft.id).copyRecovery,
          true,
        );
        await assert.rejects(run("copy", { source: draft.id }), status(409));
        const fresh = await run("recoverCopy", { source: draft.id });
        assert.notEqual(fresh.id, original.id);
        const copy = await db.resume.findUniqueOrThrow({
          where: { id: fresh.id, ownerId },
        });
        assert.deepEqual(copy.document, original.document);
        assert.equal(
          await db.resume.count({ where: { id: original.id, ownerId } }),
          1,
        );
        assert.equal((await run("copy", { source: draft.id })).id, fresh.id);
        assert.equal(
          (await run("recoverCopy", { source: draft.id })).id,
          fresh.id,
        );
        assert.equal(
          (await read()).history.find((m) => m.id === draft.id).copyRecovery,
          undefined,
        );
      }
    });
  },
);

test(
  "legacy copies serialize with application archive or replacement",
  { skip: !database },
  async () => {
    await fixture(async (context) => {
      const { ai, db, id, ownerId, read, resumes, run, source, tools } =
        context;
      const approval = await run("saveTailor", {
        source,
        changes: [{ index: 0, before: summary, after }],
      });
      const modern = await db.jobMaterial.findUniqueOrThrow({
        where: { id: approval.id },
      });
      const legacyId = randomUUID();
      const copyId = randomUUID();
      const legacyView = { ...modern.payload.view };
      delete legacyView.resumeId;
      const legacyPayload = { ...modern.payload };
      delete legacyPayload.copyCreationId;
      await db.jobMaterial.create({
        data: {
          id: legacyId,
          jobId: id,
          version: 2,
          kind: "tailor",
          payload: {
            ...legacyPayload,
            view: { ...legacyView, id: legacyId, version: 2 },
            copyId,
          },
        },
      });
      assert.equal((await run("copy", { source: legacyId })).id, copyId);
      assert.equal((await run("copy", { source: legacyId })).id, copyId);
      for (const [materialId, resumeId] of [
        [legacyId, copyId],
        [approval.id, approval.resumeId],
      ]) {
        const cv = await resumes.get(ownerId, resumeId);
        const edited = await resumes.save(
          ownerId,
          resumeId,
          cv.draftRevision,
          "Renamed copy",
          cv.document,
        );
        assert.equal((await run("copy", { source: materialId })).id, resumeId);
        await resumes.setArchived(
          ownerId,
          resumeId,
          true,
          edited.draftRevision,
        );
        const archived = await db.resume.findUniqueOrThrow({
          where: { id: resumeId },
        });
        await resumes.deleteArchived(ownerId, resumeId, archived.draftRevision);
        await resumes.create(ownerId, resumeId, "Replacement CV");
        await assert.rejects(run("copy", { source: materialId }), status(409));
        assert.equal(
          (await resumes.get(ownerId, resumeId)).title,
          "Replacement CV",
        );
      }
      await db.resume.delete({ where: { id: copyId } });

      for (const replace of [false, true]) {
        const token = (await read()).token;
        const paused = db.$extends({
          query: {
            job: {
              async findUnique({ args, query }) {
                const found = await query(args);
                if (args.include?.materials) {
                  if (replace) {
                    const job = await db.job.delete({ where: { id } });
                    const replacement = await db.job.create({
                      data: { ...job, creationId: randomUUID() },
                    });
                    assert.notEqual(replacement.creationId, job.creationId);
                  } else {
                    await db.job.update({
                      where: { id },
                      data: { archived: true },
                    });
                  }
                }
                return found;
              },
            },
          },
        });
        const controller = new tools.constructor(paused, ai, tools.documents);
        await assert.rejects(
          controller.run({ ownerId }, id, {
            action: "copy",
            source: legacyId,
            token,
          }),
          status(409),
        );
        assert.equal(await db.resume.count({ where: { id: copyId } }), 0);
        if (!replace)
          await db.job.update({ where: { id }, data: { archived: false } });
      }
    });
  },
);

test(
  "attachment rechecks CV evidence inherited through saved letters",
  { skip: !database },
  async () => {
    await fixture(
      async ({ db, id, ownerId, source, ai, tools, run, read, resumes }) => {
        await db.job.update({
          where: { id },
          data: { description: details.description + " Document API changes." },
        });
        const letter = await run("saveLetter", {
          source,
          text: "First letter.",
        });
        const revised = await run("saveLetter", {
          source: letter.id,
          text: "Revised letter.",
        });
        let unrelated = await resumes.create(
          ownerId,
          revised.id,
          "Unrelated CV",
        );
        unrelated = await resumes.save(
          ownerId,
          unrelated.id,
          unrelated.draftRevision,
          unrelated.title,
          {
            ...unrelated.document,
            content: { ...unrelated.document.content, summary: neighbor },
          },
        );
        ai.structuredResponse = async (_, __, ___, name) => {
          assert.equal(name, "job_fit");
          return {
            requirements: [0, 1].map((passage) => ({
              passage,
              required: true,
              results: { cv1: "-" },
            })),
            edits: [],
          };
        };
        const comparison = await run("compare", {
          comparisonIds: [unrelated.id],
        });
        assert.equal(comparison.candidates[0].id, unrelated.id);
        assert.ok(
          comparison.candidates[0].lines.some((line) =>
            line.includes(neighbor),
          ),
        );
        const order = (await read()).comparisonCandidates.map((c) => c.id);
        ai.structuredResponse = async (_, input, ___, name) => {
          assert.equal(name, "job_fit");
          return {
            requirements: [0, 1, 2].map((passage) => ({
              passage,
              required: passage < 2,
              results: Object.fromEntries(
                order.map((id, i) => [
                  `cv${i + 1}`,
                  id === source && passage === 2
                    ? "-"
                    : `M${input.candidates[i].lines[0].split(" ")[0]}`,
                ]),
              ),
            })),
            edits: [],
          };
        };
        const results = await run("compare");
        assert.equal(results.candidates.length, 2);
        assert.equal(
          results.candidates.find((c) => c.id === unrelated.id).fit.suitable,
          true,
        );
        assert.ok(
          results.candidates.find((c) => c.id === unrelated.id).fit.score >
            results.candidates.find((c) => c.id === source).fit.score,
        );
        assert.equal(results.candidates.find((c) => c.recommended).id, source);
        const draft = await run("saveTailor", {
          source: revised.id,
          changes: [{ index: 0, before: summary, after }],
        });
        await resumes.setArchived(
          ownerId,
          unrelated.id,
          true,
          unrelated.draftRevision,
        );
        assert.equal(
          (await read()).history.find((m) => m.id === draft.id).stale,
          false,
        );
        const attached = await run("attach", { source: draft.id });
        assert.ok(attached.id);
        const collision = await resumes.create(
          ownerId,
          draft.id,
          "Another unrelated CV",
        );
        const workspace = await read();
        const draftCandidates = workspace.candidates.filter(
          (c) => c.id === draft.id,
        );
        assert.equal(draftCandidates.length, 1);
        assert.ok(
          workspace.comparisonCandidates.some(
            (c) => c.id === draft.id && c.title === collision.title,
          ),
        );
        assert.ok(
          draftCandidates[0].lines.some((line) => line.includes(after)),
        );
        const draftLetter = await run("saveLetter", {
          source: draft.id,
          text: "Draft letter.",
        });
        await resumes.setArchived(
          ownerId,
          collision.id,
          true,
          collision.draftRevision,
        );
        assert.equal(
          (await read()).history.find((m) => m.id === draftLetter.id).stale,
          false,
        );
        const token = (await read()).token;
        const cv = await resumes.get(ownerId, source);
        const before = await db.job.findUniqueOrThrow({ where: { id } });
        const changedDuringAttach = db.$extends({
          query: {
            job: {
              async updateMany({ args, query }) {
                await resumes.save(
                  ownerId,
                  source,
                  cv.draftRevision,
                  cv.title,
                  {
                    ...cv.document,
                    content: { ...cv.document.content, summary: neighbor },
                  },
                );
                return query(args);
              },
            },
          },
        });
        const controller = new tools.constructor(
          changedDuringAttach,
          ai,
          tools.documents,
        );
        await assert.rejects(
          controller.run({ ownerId }, id, {
            action: "attach",
            attemptId: randomUUID(),
            source: draft.id,
            token,
          }),
          status(409),
        );
        assert.deepEqual(
          await db.jobSubmission.findMany({
            where: { jobId: id },
            select: { id: true },
          }),
          [attached],
        );
        assert.equal(
          (await db.job.findUniqueOrThrow({ where: { id } })).revision,
          before.revision,
        );
        assert.equal(
          (await read()).history.find((m) => m.id === draft.id).stale,
          true,
        );
        const resumeCount = await db.resume.count({ where: { ownerId } });
        const historyCount = (await read()).history.length;
        await assert.rejects(
          run("saveTailor", {
            source: revised.id,
            changes: [{ index: 0, before: summary, after }],
          }),
          status(409),
        );
        assert.equal(
          await db.resume.count({ where: { ownerId } }),
          resumeCount,
        );
        assert.equal((await read()).history.length, historyCount);
        await assert.rejects(
          run("saveLetter", {
            source: revised.id,
            text: "Historical edit.",
          }),
          status(409),
        );
        assert.equal((await read()).history.length, historyCount);
      },
    );
  },
);

async function waitForEvidenceWriters(db, count, lockType = "advisory") {
  for (let attempt = 0; attempt < 100; attempt++) {
    const [locks] = await db.$queryRaw`
      SELECT count(*)::int AS waiting FROM pg_locks
      WHERE locktype = ${lockType} AND NOT granted
        AND pid IN (SELECT pid FROM pg_stat_activity WHERE datname = current_database())
    `;
    if (locks.waiting === count) return;
    await delay(20);
  }
  assert.fail(`Expected ${count} transactions waiting on evidence locks`);
}

test(
  "attachments hold database locks against writers without advisory locks",
  { skip: !database, timeout: 20000 },
  async () => {
    const { workspace, record } = await import("../dist/jobs/job-materials.js");
    const { ContentLibraryService } =
      await import("../dist/content-library/content-library.service.js");
    for (const profile of [false, true]) {
      await fixture(async ({ ai, db, id, ownerId, source, tools, read }) => {
        const entryId = randomUUID();
        if (profile) {
          await db.resume.delete({ where: { id: source } });
          await new ContentLibraryService(db).create(ownerId, entryId, {
            kind: "skills",
            fields: { category: "Tools" },
            skills: [{ id: randomUUID(), name: "React", level: "" }],
          });
        }
        const config = ai.configuration();
        const base = await workspace(db, ownerId, id, config);
        const evidenceId = profile ? "profile" : source;
        const draft = await record(
          db,
          base,
          config,
          base.sources.get(evidenceId).document,
          {
            kind: "tailor",
            source: evidenceId,
            title: "Approved CV",
          },
        );
        const token = (await read()).token;
        const entered = Promise.withResolvers();
        const release = Promise.withResolvers();
        const paused = db.$extends({
          query: {
            jobSubmission: {
              async create({ args, query }) {
                entered.resolve();
                await release.promise;
                return query(args);
              },
            },
          },
        });
        const controller = new tools.constructor(paused, ai, tools.documents);
        const attach = controller.run({ ownerId }, id, {
          action: "attach",
          attemptId: randomUUID(),
          source: draft.id,
          token,
        });
        await Promise.race([entered.promise, attach]);
        const oldWrite = profile
          ? db.libraryEntry.update({
              where: { id: entryId },
              data: { archivedAt: new Date() },
            })
          : db.resume.update({
              where: { id: source },
              data: { draftRevision: { increment: 1 } },
            });
        const operations = Promise.all([attach, oldWrite]);
        try {
          await waitForEvidenceWriters(
            db,
            1,
            profile ? "relation" : "transactionid",
          );
        } finally {
          release.resolve();
          await operations;
        }
        assert.equal(
          (await read()).history.find((m) => m.id === draft.id).stale,
          true,
        );
      });
    }
  },
);

test(
  "material commits serialize with active CV and Library writes",
  { skip: !database, timeout: 20000 },
  async () => {
    const { workspace, record } = await import("../dist/jobs/job-materials.js");
    const { ContentLibraryService } =
      await import("../dist/content-library/content-library.service.js");
    await fixture(async ({ db, id, ownerId, source, ai, resumes }) => {
      const config = ai.configuration();
      const library = new ContentLibraryService(db);
      const snapshot = () => workspace(db, ownerId, id, config);
      await db.resume.delete({ where: { id: source } });
      const entryId = randomUUID();
      const skills = (name) => ({
        kind: "skills",
        fields: { category: "Tools" },
        skills: [{ id: randomUUID(), name, level: "" }],
      });
      await library.create(ownerId, entryId, skills("React"));
      const before = await snapshot();
      const letter = {
        kind: "letter",
        source: "profile",
        title: "Letter",
        text: "Draft",
      };
      const reachedWrite = Promise.withResolvers();
      const releaseWrite = Promise.withResolvers();
      const paused = db.$extends({
        query: {
          jobMaterial: {
            async create({ args, query }) {
              reachedWrite.resolve();
              await releaseWrite.promise;
              return query(args);
            },
          },
        },
      });
      const save = record(
        paused,
        before,
        config,
        before.sources.get("profile").document,
        letter,
      );
      await Promise.race([reachedWrite.promise, save]);
      const edit = library.update(ownerId, entryId, 1, skills("Vue"));
      const add = resumes.create(ownerId, randomUUID(), "New CV");
      const oldResumeWriter = db.resume.create({
        data: {
          ownerId,
          title: "CV from older writer",
          document: before.sources.get("profile").document,
        },
      });
      const oldLibraryWriter = db.libraryEntry.update({
        where: { id: entryId },
        data: { updatedAt: new Date() },
      });
      const writes = Promise.all([
        save,
        edit,
        add,
        oldResumeWriter,
        oldLibraryWriter,
      ]);
      try {
        await waitForEvidenceWriters(db, 2);
        await waitForEvidenceWriters(db, 2, "relation");
      } finally {
        releaseWrite.resolve();
        await writes;
      }

      const cv = await add;
      const active = await snapshot();
      const editStarted = Promise.withResolvers();
      const releaseEdit = Promise.withResolvers();
      const pausedResume = db.$extends({
        query: {
          resume: {
            async updateManyAndReturn({ args, query }) {
              editStarted.resolve();
              await releaseEdit.promise;
              return query(args);
            },
          },
        },
      });
      const editing = new resumes.constructor(pausedResume).save(
        ownerId,
        cv.id,
        cv.draftRevision,
        "Edited CV",
        cv.document,
      );
      await Promise.race([editStarted.promise, editing]);
      const rejected = assert.rejects(
        record(db, active, config, cv.document, { ...letter, source: cv.id }),
        status(409),
      );
      try {
        await waitForEvidenceWriters(db, 1);
      } finally {
        releaseEdit.resolve();
        await Promise.all([editing, rejected]);
      }
    });
  },
);

test(
  "live synthetic tailoring, letter generation and scoped refinement",
  {
    skip: !database || process.env.OGMA_JOB_TOOLS_LIVE !== "1",
    timeout: 120000,
  },
  async () => {
    await fixture(async ({ run, source }) => {
      const { changes } = await run("tailor", {
        source,
        instructions:
          "Lead the summary with the inventory REST API. Remove the vague wording and keep both technologies.",
      });
      assert.ok(changes.length);
      assert.match(changes[0].after, /inventory/i);
      const saved = await run("saveTailor", { source, changes });
      const draft = { source: saved.id };
      const { text } = await run("letter", draft);
      assert.match(text, /inventory|PostgreSQL|Node\.js/i);
      const parts = text.split(/\n\s*\n/u);
      assert.ok(parts.length >= 2);
      const adjusted = await run("letter", {
        ...draft,
        text,
        passage: 0,
        instructions: "Replace only the salutation with Dear Northstar team,",
      });
      assert.match(adjusted.text, /Dear Northstar team/i);
      assert.equal(
        adjusted.text
          .split(/\n\s*\n/u)
          .slice(1)
          .join("\n\n"),
        parts.slice(1).join("\n\n"),
      );
      assert.equal(
        (await run("saveLetter", { ...draft, text: adjusted.text })).text,
        adjusted.text,
      );
    });
  },
);

test(
  "subset comparisons validate membership, disclose omissions and expire on CV changes",
  { skip: !database, timeout: 60000 },
  async () => {
    await fixture(async ({ read, run, ownerId, source, ai, resumes }) => {
      const other = await resumes.create(ownerId, randomUUID(), "Excluded");
      await resumes.save(ownerId, other.id, other.draftRevision, other.title, {
        ...other.document,
        content: { ...other.document.content, summary },
      });
      let calls = 0;
      ai.structuredResponse = async () => {
        calls++;
        return {
          edits: [],
          requirements: [0, 1].map((passage) => ({
            passage,
            required: true,
            results: { cv1: "M0" },
          })),
        };
      };
      for (const comparisonIds of [[], [source, source], [randomUUID()]])
        await assert.rejects(run("compare", { comparisonIds }), status(400));
      const subset = await run("compare", { comparisonIds: [source] });
      assert.equal(subset.totalCandidates, 2);
      assert.deepEqual(
        subset.candidates.map((c) => c.id),
        [source],
      );
      assert.equal((await read()).history[0].stale, false);
      assert.equal(
        (await run("compare", { comparisonIds: [source] })).id,
        subset.id,
      );
      assert.equal(calls, 1);
      await run("compare", { comparisonIds: [other.id] });
      assert.equal(calls, 2);
      const promoted = await run("compare", { comparisonIds: [source] });
      assert.deepEqual(promoted.candidates, subset.candidates);
      assert.equal((await read()).history[0].id, promoted.id);
      assert.equal(calls, 2);
      await resumes.create(ownerId, randomUUID(), "Added");
      assert.equal((await read()).history[0].stale, true);
    });
  },
);
