import assert from "node:assert/strict";
import process from "node:process";
import { chromium } from "playwright";
import { ImportExtractionService } from "../dist/imports/import-extraction.service.js";
import { test } from "node:test";
import { proposeImportedResume } from "../dist/imports/propose-imported-resume.js";

test("import removes layout spaces and joins wrapped bullets in editable content", async () => {
  const browser = await chromium.launch({
    channel: process.env.CHROMIUM_CHANNEL,
  });
  let extracted;
  try {
    const page = await browser.newPage();
    await page.setContent(
      "<pre>Alex Morgan\nOttawa, Canada | Remote | Open to Relocation   •   +1 613 555 0100   •   alex@example.test\nSoftware Engineer\nBuilds tools for small businesses.\nExperience\nExample Company\n2020 - 2022\nEngineer\n- Built   reusable   features for new\nclient projects.\n- Reviewed code.</pre>",
    );
    extracted = await new ImportExtractionService().extract({
      format: "pdf",
      base64: (await page.pdf()).toString("base64"),
    });
  } finally {
    await browser.close();
  }
  const { document } = proposeImportedResume(extracted.text, extracted.links);
  assert.equal(
    document.content.contact.address,
    "Ottawa, Canada | Remote | Open to Relocation",
  );
  assert.equal(document.content.targetTitle, "Software Engineer");
  assert.equal(document.content.summary, "Builds tools for small businesses.");
  const blocks = document.content.experience[0].description.content;
  const texts = blocks.map((block) =>
    block.content[0].content[0].content.map((node) => node.text).join(""),
  );
  assert.deepEqual(texts, [
    "Built reusable features for new client projects.",
    "Reviewed code.",
  ]);
});
