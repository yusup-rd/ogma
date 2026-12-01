import { test } from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import { chromium } from "playwright";
import { ImportExtractionService } from "../dist/imports/import-extraction.service.js";
import { exportDiagnostics } from "../dist/resumes/resume-report-rules.js";

test("PDF link labels exclude adjacent contact text", async () => {
  const browser = await chromium.launch({
    channel: process.env.CHROMIUM_CHANNEL,
  });
  try {
    const page = await browser.newPage();
    const links = [
      {
        label: "linkedin.com/in/example",
        url: "https://linkedin.com/in/example",
      },
      { label: "+1 555 123 4567", url: "tel:+15551234567" },
      { label: "alex@example.test", url: "mailto:alex@example.test" },
    ];
    await page.setContent(
      `<p style="font:14px Arial">Example City | Remote | Open to Relocation <a href="${links[0].url}">${links[0].label}</a></p>${links
        .slice(1)
        .map((link) => `<p><a href="${link.url}">${link.label}</a></p>`)
        .join("")}`,
    );
    const pdf = await page.pdf();
    const extracted = await new ImportExtractionService().extract({
      format: "pdf",
      base64: pdf.toString("base64"),
    });
    assert.deepEqual(
      extracted.links,
      links.map((link) => ({ ...link, page: 1 })),
    );
  } finally {
    await browser.close();
  }
});

test("link findings identify only failures and explain the expected action", () => {
  const links = [
    { label: "Email", url: "mailto:alex@example.test" },
    { label: "Portfolio", url: "https://example.test/work" },
    { label: "Writing", url: "https://example.test/articles" },
    { label: "Phone", url: "tel:+15551234567" },
  ];
  const extracted = {
    text: "",
    pageCount: 1,
    links: [
      { ...links[0], page: 1 },
      { label: "City Portfolio", url: links[1].url, page: 1 },
      { label: links[2].label, url: "https://example.test/wrong", page: 2 },
    ],
  };
  const inspection = {
    text: "",
    headings: [],
    links,
    overflow: false,
    detachedHeadings: false,
    smallText: false,
    pageCount: 1,
  };
  const content = {
    contact: {
      firstName: "Alex",
      lastName: "Morgan",
      phone: "+1 555 123 4567",
      email: "alex@example.test",
    },
  };
  const check = exportDiagnostics(content, inspection, extracted, "pdf").find(
    (item) => item.id === "links",
  );
  assert.equal(check.label, "Clickable links");
  assert.match(check.reason, /3 of 4 links could not be fully verified/);
  assert.equal(check.evidence.length, 3);
  assert(
    !check.evidence.some((item) => item.excerpt.includes("Link text: Email")),
  );
  assert.match(check.evidence[0].excerpt, /Link text: Portfolio/);
  assert.match(
    check.evidence[0].excerpt,
    /displayed text could not be verified/,
  );
  assert.equal(check.evidence[1].page, 2);
  assert.match(
    check.evidence[1].excerpt,
    /opens https:\/\/example.test\/wrong instead/,
  );
  assert.match(check.evidence[2].excerpt, /clickable link was not found/);
  assert.match(check.action, /your contact details need no changes/);
});

test("swapped destinations identify the wrong target and repeated labels report uncertainty", () => {
  const links = [
    { label: "Portfolio", url: "https://example.test/work" },
    { label: "Writing", url: "https://example.test/articles" },
  ];
  const inspection = {
    text: "",
    headings: [],
    links,
    overflow: false,
    detachedHeadings: false,
    smallText: false,
    pageCount: 1,
  };
  const check = (observed) =>
    exportDiagnostics(
      { contact: { firstName: "", lastName: "", phone: "", email: "" } },
      inspection,
      { text: "", pageCount: 1, links: observed },
      "pdf",
    ).find((item) => item.id === "links");
  const swapped = check([
    { ...links[0], url: links[1].url },
    { ...links[1], url: links[0].url },
  ]);
  assert.match(
    swapped.evidence[0].excerpt,
    /opens https:\/\/example.test\/articles instead/,
  );
  const ambiguous = check([
    { label: "Portfolio", url: "https://example.test/one" },
    { label: "Portfolio", url: "https://example.test/two" },
  ]);
  assert.match(ambiguous.evidence[0].excerpt, /Several exported links/);
});

test("exact exported links are reserved before diagnosing a similar label", () => {
  const links = [
    { label: "Missing", url: "https://example.test/one" },
    { label: "Present", url: "https://example.test/one" },
  ];
  const checks = exportDiagnostics(
    { contact: { firstName: "", lastName: "", phone: "", email: "" } },
    {
      text: "",
      headings: ["Work", "Work"],
      links,
      overflow: false,
      detachedHeadings: false,
      smallText: false,
      pageCount: 1,
    },
    { text: "Work", pageCount: 1, links: [{ ...links[1], page: 1 }] },
    "pdf",
  );
  const link = checks.find((check) => check.id === "links");
  assert.equal(link.evidence.length, 1);
  assert.match(link.evidence[0].excerpt, /not found/);
  assert(!link.evidence[0].excerpt.includes("Detected text"));
  assert(checks.find((check) => check.id === "reading-order").rating < 5);
});
