import { test } from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import { ConfigService } from "@nestjs/config";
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

test("a cover letter preview leaves a PDF slot for Resume Check", async () => {
  const renderer = new DocumentPrototypeService(
    new ConfigService({ CHROMIUM_CHANNEL: process.env.CHROMIUM_CHANNEL }),
  );
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const html = "<p>Synthetic printable document</p>";
  const preview = renderer.printPdf(
    html,
    async () => {
      entered.resolve();
      await release.promise;
    },
    "letter",
  );
  try {
    await Promise.race([entered.promise, preview]);
    await assert.rejects(
      renderer.printPdf(html, undefined, "letter"),
      (error) => error.getStatus() === 503,
    );
    const pdf = await renderer.printPdf(html);
    assert.equal(pdf.toString("ascii", 0, 4), "%PDF");
  } finally {
    release.resolve();
    try {
      await preview;
    } finally {
      await renderer.onModuleDestroy();
    }
  }
});
