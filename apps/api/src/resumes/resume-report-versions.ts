import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { z } from "zod";
import { engineVersion } from "@ogma/contracts/resume-report";

const readModule = createRequire(__filename);
const packageVersion = (name: string) =>
  z
    .object({ version: z.string() })
    .parse(
      JSON.parse(
        readFileSync(
          name === "docx"
            ? join(dirname(dirname(readModule.resolve(name))), "package.json")
            : readModule.resolve(`${name}/package.json`),
          "utf8",
        ),
      ),
    ).version;
const fingerprint = (paths: string[]) => {
  const hash = createHash("sha256");
  for (const path of [...paths].sort()) hash.update(readFileSync(path));
  return hash.digest("hex").slice(0, 16);
};
const layouts = join(__dirname, "../resume-layouts");
// Hash deployed code and exact parser packages so a deployment can stale a saved report without a CV edit.
export const reportVersions = {
  engineVersion: `${engineVersion}-${fingerprint([
    ...[
      "resume-analysis.service.js",
      "uploaded-resume-check.service.js",
      "ai/resume-analysis-ai.service.js",
      "resume-report-content.js",
      "ai/resume-review-text.js",
      "ai/resume-semantic-policy.js",
      "ai/resume-ai-prompts.js",
      "ai/resume-metric-style.js",
      "ai/resume-ai-findings.js",
      "ai/resume-ai-response.js",
      "ai/resume-ai-errors.js",
      "ai/resume-ai-batches.js",
      "ai/resume-ai-excerpts.js",
      "resume-report-rules.js",
      "resume-reading-order.js",
      "resume-word-report-inputs.js",
    ].map((file) => join(__dirname, file)),
    readModule.resolve("@ogma/contracts/resume-report"),
    join(__dirname, "../imports/propose-imported-resume.js"),
    readModule.resolve("@ogma/contracts/resolve-resume"),
    join(
      dirname(readModule.resolve("@ogma/contracts/resolve-resume")),
      "rich-text-flow.cjs",
    ),
  ])}`,
  parserVersion: `pdfjs-${packageVersion("pdfjs-dist")}/mammoth-${packageVersion("mammoth")}/${fingerprint([join(__dirname, "../imports/extract-import-process.js")])}`,
  rendererVersion: `docx-${packageVersion("docx")}/ogma-${fingerprint([
    readModule.resolve("@ogma/contracts/resolve-resume"),
    join(
      dirname(readModule.resolve("@ogma/contracts/resolve-resume")),
      "rich-text-flow.cjs",
    ),
    ...readdirSync(layouts)
      .filter((file) => file.endsWith(".js"))
      .map((file) => join(layouts, file)),
    join(__dirname, "../document-prototype/document-prototype.service.js"),
  ])}`,
};
