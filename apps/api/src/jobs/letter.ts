import { fontStyles } from "../resume-layouts/render-resume-layout";
// cspell:ignore calt
import type { LayoutDraft } from "../resume-layouts/layout-draft";
import type { Page } from "playwright";

// Measure the same loaded fonts and printable width Chromium will use for
// the PDF. Leave a small rounding allowance for conversion to print points.
export async function fitLetter(page: Page) {
  await page.emulateMedia({ media: "print" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    const layout = document.createElement("style");
    document.head.append(layout);
    for (const [margin, leading, gap, size] of [
      [22, 1.6, 11, 11],
      [22, 1.46, 9, 11],
      [18, 1.4, 8, 11],
      [16, 1.35, 7, 10.5],
      [15, 1.3, 6, 10],
    ]) {
      const horizontal = margin + 2;
      layout.textContent = `@page{margin:${margin}mm ${horizontal}mm}
        body{width:${210 - 2 * horizontal - 1}mm;font-size:${size}pt;line-height:${leading}}
        p{margin-bottom:${gap}pt}`;
      if (
        document.body.getBoundingClientRect().height <=
        ((297 - 2 * margin - 2) * 96) / 25.4
      )
        return;
    }
    // Keep genuinely long letters readable on multiple pages.
    layout.remove();
  });
}
const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function letterHtml(
  contact: LayoutDraft["content"]["contact"],
  company: string,
  role: string,
  text: string,
) {
  const name = escape(
    [contact.firstName, contact.lastName].filter(Boolean).join(" "),
  );
  const details = escape(
    [contact.email, contact.phone, contact.website]
      .filter(Boolean)
      .join("  ·  "),
  );
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Cover letter</title><style>
${fontStyles("inter")}
@page{size:A4;margin:22mm 24mm}
/* Keep Inter's contextual punctuation out of the PDF text layer. */
body{margin:0;color:#20242a;font:11pt/1.6 "Ogma Inter",sans-serif;font-feature-settings:"calt" 0,"case" 0;overflow-wrap:anywhere;white-space:pre-wrap}
header{border-top:1.5pt solid #334155;padding:12pt 0 15pt;border-bottom:1pt solid #cbd2da;font-size:10pt;color:#475569;break-after:avoid}
h1{font-size:21pt;letter-spacing:-.7pt;margin:0;color:#17212e}
h2{font-size:12pt;color:#334155;margin:21pt 0 16pt;break-after:avoid}
p{margin:0 0 11pt;orphans:3;widows:3}
p:last-of-type,p:nth-last-of-type(2){break-after:avoid}
p:last-of-type{break-inside:avoid}
footer{break-inside:avoid;font-weight:600}
</style><body><header><h1>${name}</h1>${details}</header><h2>${escape(role)} · ${escape(company)}</h2>${text
    .trim()
    .split(/\n\s*\n/u)
    .map((p) => "<p>" + escape(p) + "</p>")
    .join("")}<footer>${name}</footer></body></html>`;
}
