import { createHash } from "node:crypto";
import type { EvidenceAnchor } from "@ogma/contracts/resume-report";
import type { ResumeDocument } from "@ogma/contracts/resume-workspace";
import type {
  RichText,
  RichBlock,
} from "../../../../packages/contracts/resume-content";

type Paragraph = Extract<RichBlock, { type: "paragraph" }>;
type Inline = NonNullable<Paragraph["content"]>[number];
interface Run {
  start: number;
  end: number;
  node: Inline;
  paragraph: Paragraph;
}
export interface RewriteTarget {
  anchor: EvidenceAnchor;
  start: number;
  end: number;
  before: string;
  fieldHash: string;
}
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

function fieldFor(
  document: ResumeDocument,
  anchor: EvidenceAnchor,
): string | RichText {
  if (anchor.section === "summary" && anchor.field === "summary")
    return document.content.summary;
  const section = anchor.section;
  if (
    ![
      "experience",
      "projects",
      "education",
      "volunteering",
      "publications",
    ].includes(section)
  )
    throw new Error("Unsupported writing field");
  const entries =
    document.content[
      section as
        | "experience"
        | "projects"
        | "education"
        | "volunteering"
        | "publications"
    ];
  const entry = entries.find((item) => item.id === anchor.entryId);
  if (!entry) throw new Error("Writing entry missing");
  if (anchor.field.startsWith("project:") && "projects" in entry) {
    const project = entry.projects?.find(
      (item) => item.id === anchor.field.slice(8),
    );
    if (project) return project.description;
  }
  if (anchor.field !== "description")
    throw new Error("Unsupported writing field");
  return entry.description;
}

function flatten(value: string | RichText) {
  let text = "";
  const runs: Run[] = [];
  const walk = (blocks: RichBlock[]) => {
    for (const block of blocks) {
      if (block.type === "paragraph") {
        for (const inline of block.content ?? []) {
          const start = text.length;
          text += inline.type === "text" ? inline.text : "\n";
          runs.push({
            start,
            end: text.length,
            node: inline,
            paragraph: block,
          });
        }
        text += "\n";
      } else
        for (const item of block.content) {
          text += "• ";
          walk(item.content);
        }
    }
  };
  if (typeof value === "string") text = value;
  else walk(value.content ?? []);
  let normalized = "";
  const map: number[] = [];
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (/\s/u.test(char)) {
      if (normalized && !normalized.endsWith(" ")) {
        normalized += " ";
        map.push(index);
      }
    } else {
      normalized += char;
      map.push(index);
    }
  }
  return { text, runs, normalized, map };
}

export function rewriteTarget(
  document: ResumeDocument,
  anchor: EvidenceAnchor,
): RewriteTarget {
  const field = fieldFor(document, anchor);
  const source = flatten(field);
  const quote = anchor.excerpt.replace(/\s+/gu, " ").trim();
  const at = source.normalized.indexOf(quote);
  if (!quote || at < 0 || source.normalized.indexOf(quote, at + 1) >= 0)
    throw new Error(
      "The quoted passage is missing or repeated. Open it in Content to edit it directly.",
    );
  if (quote.replace(/^•\s+/u, "").includes("• "))
    throw new Error("Choose a finding affecting one sentence or bullet.");
  let start = at,
    end = at + quote.length;
  for (const segment of new Intl.Segmenter("en", {
    granularity: "sentence",
  }).segment(source.normalized)) {
    if (
      segment.index <= at &&
      segment.index + segment.segment.length >= at + quote.length
    ) {
      start = segment.index;
      end = segment.index + segment.segment.trimEnd().length;
      break;
    }
  }
  const bullet = source.normalized.lastIndexOf("• ", at);
  if (bullet >= start) start = bullet + 2;
  const nextBullet = source.normalized.indexOf("• ", at + quote.length);
  if (nextBullet >= 0 && nextBullet < end) end = nextBullet;
  while (source.normalized[start] === " ") start++;
  while (source.normalized[end - 1] === " ") end--;
  const rawStart = source.map[start],
    rawEnd = source.map[end - 1] + 1;
  const before = source.text.slice(rawStart, rawEnd);
  if (!before.trim() || before.length > 4000)
    throw new Error("Open this passage in Content to edit it directly.");
  return {
    anchor,
    start: rawStart,
    end: rawEnd,
    before,
    fieldHash: hash(field),
  };
}

export function applyRewrite(
  document: ResumeDocument,
  target: RewriteTarget,
  replacement: string,
) {
  const next = structuredClone(document);
  const field = fieldFor(next, target.anchor);
  const source = flatten(field);
  if (
    hash(field) !== target.fieldHash ||
    source.text.slice(target.start, target.end) !== target.before
  )
    throw new Error("The passage changed. Generate a new suggestion.");
  if (typeof field === "string") {
    next.content.summary =
      field.slice(0, target.start) + replacement + field.slice(target.end);
    return next;
  }
  let inserted = false;
  const touched = new Set<Paragraph>();
  for (const run of source.runs) {
    const from = Math.max(0, target.start - run.start);
    const to = Math.min(run.end - run.start, target.end - run.start);
    if (from >= to) continue;
    touched.add(run.paragraph);
    if (run.node.type === "text") {
      run.node.text =
        run.node.text.slice(0, from) +
        (inserted ? "" : replacement) +
        run.node.text.slice(to);
      inserted = true;
    } else
      run.paragraph.content = run.paragraph.content?.filter(
        (node) => node !== run.node,
      );
  }
  if (!inserted) throw new Error("The passage could not be safely replaced.");
  const prune = (blocks: RichBlock[]): RichBlock[] =>
    blocks.filter((block) => {
      if (block.type === "paragraph") {
        block.content = block.content?.filter(
          (node) => node.type !== "text" || node.text.length > 0,
        );
        return (
          !touched.has(block) ||
          Boolean(
            block.content?.some(
              (node) => node.type === "text" && node.text.trim(),
            ),
          )
        );
      }
      for (const item of block.content)
        item.content = prune(item.content) as typeof item.content;
      return true;
    });
  field.content = prune(field.content ?? []);
  return next;
}

export function validateRewriteFacts(
  before: string,
  detail: string,
  after: string,
) {
  const numbers = (text: string) =>
    text.match(/\d+(?:[.,]\d+)*(?:%|\+)?/g) ?? [];
  const original = new Set(numbers(before)),
    allowed = new Set([...original, ...numbers(detail)]),
    proposed = new Set(numbers(after));
  if (
    [...proposed].some((number) => !allowed.has(number)) ||
    [...original].some((number) => !proposed.has(number))
  )
    throw new Error(
      "The suggestion changed a number. Try again or edit the passage yourself.",
    );
  const allowedWords = new Set(
    (
      (before + " " + detail)
        .toLocaleLowerCase()
        .match(/[\p{L}\p{N}+#.-]+/gu) ?? []
    ).map((word) => word.replace(/^[.-]+|[.-]+$/g, "")),
  );
  for (const match of after.matchAll(
    /(?<![\p{L}\p{N}])[\p{Lu}][\p{L}\p{N}+#.-]*/gu,
  )) {
    const prefix = after.slice(0, match.index).trimEnd();
    if (
      prefix &&
      !/[.!?]$/u.test(prefix) &&
      !allowedWords.has(
        match[0].toLocaleLowerCase().replace(/^[.-]+|[.-]+$/g, ""),
      )
    )
      throw new Error(
        "The suggestion introduced an unsupported name or qualification.",
      );
  }
  const urls = before.match(/https?:\/\/\S+/g) ?? [];
  if (urls.some((url) => !after.includes(url)))
    throw new Error("The suggestion changed a link.");
  if (!after.trim() || /\[[^\]]+\]/u.test(after))
    throw new Error(
      "The suggestion needs information that has not been supplied.",
    );
}
