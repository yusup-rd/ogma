import { test } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import process from "node:process";
import { ConfigService } from "@nestjs/config";
import { chromium } from "playwright";
import { DocumentPrototypeService } from "../dist/document-prototype/document-prototype.service.js";
import { ImportExtractionService } from "../dist/imports/import-extraction.service.js";
import { sampleContent } from "../dist/resume-layouts/demo-resume.js";
import { fitLetter, letterHtml } from "../dist/jobs/letter.js";

test("cover letters print professional details and user content as selectable text across page breaks", async () => {
  const renderer = new DocumentPrototypeService(
    new ConfigService({ CHROMIUM_CHANNEL: process.env.CHROMIUM_CHANNEL }),
  );
  const parser = new ImportExtractionService();
  try {
    for (const count of [1, 10, 32]) {
      const paragraphs = Array.from(
        { length: count },
        (_, i) =>
          `Project ${i + 1}. I built accessible dashboards for the regional clinic. I also reviewed the navigation and published a reusable guide for the team.`,
      );
      const text = [
        "Dear hiring team,",
        ...paragraphs,
        "Проекты команды · <script>example</script>",
        "Sincerely,",
      ].join("\n\n");
      const html = letterHtml(
        sampleContent.contact,
        "Example & Co.",
        "Engineer <UI>",
        text,
      );
      assert.ok(!html.includes("<script>"));
      const bytes = await renderer.printPdf(html, fitLetter, "letter");
      const result = await parser.extract({
        format: "pdf",
        base64: bytes.toString("base64"),
      });
      const extracted = result.text.replace(/\s+/gu, " ").trim();
      assert.ok(count <= 10 ? result.pageCount === 1 : result.pageCount > 1);
      assert.ok(extracted.includes(sampleContent.contact.phone));
      assert.match(extracted, /Engineer <UI> · Example & Co\./u);
      assert.ok(extracted.includes(paragraphs.at(-1)));
      assert.match(extracted, /Проекты команды · <script>example<\/script>/u);
      assert.ok(extracted.endsWith("Sincerely, John Doe"));
    }
  } finally {
    await renderer.onModuleDestroy();
  }
});

test("a cover letter preview leaves both regular page slots available", async () => {
  const renderer = new DocumentPrototypeService(
    new ConfigService({ CHROMIUM_CHANNEL: process.env.CHROMIUM_CHANNEL }),
  );
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const html =
    '<main class="workspace"><p>Synthetic printable document</p></main>';
  const preview = renderer.printPdf(
    html,
    async () => {
      entered.resolve();
      await release.promise;
    },
    "letter",
  );
  const inspectionEntered = Promise.withResolvers();
  const inspection = renderer.inspectResume(html, async () => {
    inspectionEntered.resolve();
    await release.promise;
  });
  const paused = Promise.all([preview, inspection]);
  try {
    await Promise.race([
      Promise.all([entered.promise, inspectionEntered.promise]),
      paused,
    ]);
    await assert.rejects(
      renderer.printPdf(html, undefined, "letter"),
      (error) => error.getStatus() === 503,
    );
    const pdf = await renderer.printPdf(html, async () => {
      await assert.rejects(
        renderer.prepareHtml(html, async () => {}),
        (error) => error.getStatus() === 503,
      );
      const check = await renderer.printPdf(html, undefined, "check");
      assert.equal(check.toString("ascii", 0, 4), "%PDF");
    });
    assert.equal(pdf.toString("ascii", 0, 4), "%PDF");
  } finally {
    release.resolve();
    try {
      await paused;
    } finally {
      await renderer.onModuleDestroy();
    }
  }
});

test("a letter context timeout leaves the resume browser running", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const letterRequested = Promise.withResolvers();
  const letterContext = Promise.withResolvers();
  const resumeEntered = Promise.withResolvers();
  const releaseResume = Promise.withResolvers();
  let resumeClosed = false;
  const letterBrowser = {
    once() {},
    newContext() {
      letterRequested.resolve();
      return letterContext.promise;
    },
    async close() {
      letterContext.reject(new Error("Closed letter browser"));
    },
  };
  const resumeBrowser = {
    once() {},
    async newContext() {
      return {
        async newPage() {
          return {
            setDefaultTimeout() {},
            async setContent() {},
            async pdf() {
              assert.equal(resumeClosed, false);
              return Buffer.from("%PDF");
            },
          };
        },
        async close() {},
      };
    },
    async close() {
      resumeClosed = true;
    },
  };
  let launches = 0;
  t.mock.method(chromium, "launch", async () =>
    ++launches === 1 ? letterBrowser : resumeBrowser,
  );
  const renderer = new DocumentPrototypeService(new ConfigService());
  const letter = assert.rejects(
    renderer.printPdf("<p>Letter</p>", undefined, "letter"),
    (error) => error.getStatus() === 503,
  );
  await Promise.race([letterRequested.promise, letter]);
  t.mock.timers.tick(1000);
  const resume = renderer.printPdf("<p>Resume</p>", async () => {
    resumeEntered.resolve();
    await releaseResume.promise;
  });
  try {
    await Promise.race([resumeEntered.promise, resume]);
    t.mock.timers.tick(19000);
    await letter;
    assert.equal(resumeClosed, false);
  } finally {
    releaseResume.resolve();
    try {
      assert.equal((await resume).toString("ascii"), "%PDF");
    } finally {
      await renderer.onModuleDestroy();
    }
  }
});
