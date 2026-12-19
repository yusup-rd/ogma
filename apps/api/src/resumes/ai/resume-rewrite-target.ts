import { createHash } from "node:crypto";
import type { EvidenceAnchor } from "@ogma/contracts/resume-report";
import type { ResumeDocument } from "@ogma/contracts/resume-workspace";
import type {
  RichText,
  RichBlock,
} from "../../../../../packages/contracts/resume-content";
import { linkedTextParts } from "../../resume-layouts/resume-links";
import { formatResumeCounts } from "./resume-metric-style";
import { reviewUnits } from "./resume-review-text";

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
  const items: {
    start: number;
    end: number;
    markerEnd: number;
    id?: string;
  }[] = [];
  const walk = (blocks: RichBlock[], listItem = false) => {
    for (const [index, block] of blocks.entries()) {
      if (block.type === "paragraph") {
        if (index > 0 && !listItem) text += "\n";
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
        for (const [index, item] of block.content.entries()) {
          const start = text.length;
          text +=
            block.type === "orderedList"
              ? `${(block.attrs?.start ?? 1) + index}. `
              : "• ";
          const markerEnd = text.length;
          walk(item.content, true);
          items.push({
            start,
            markerEnd,
            end: text.length,
            id: item.attrs?.id,
          });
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
  return { text, runs, normalized, map, items };
}

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
function indexField(field: string | RichText) {
  const source = flatten(field);
  return {
    source,
    units: reviewUnits(source.text),
    sentences: Array.from(segmenter.segment(source.normalized)),
    gaps: [...source.text.matchAll(/\n\s*\n/gu)],
    orderedItems: [...source.items].sort((a, b) => a.start - b.start),
  };
}

// Keep indexes local to the operation. applyRewrite clones the document,
// so reuse an unchanged field only after checking its content fingerprint.
export function rewriteIndex() {
  const fields = new Map<string, ReturnType<typeof indexField>>();
  const sentences = new Map<string, string[]>();
  return {
    field(value: string | RichText, fingerprint: string) {
      let indexed = fields.get(fingerprint);
      if (!indexed) fields.set(fingerprint, (indexed = indexField(value)));
      return indexed;
    },
    sentences(text: string) {
      let parts = sentences.get(text);
      if (!parts)
        sentences.set(
          text,
          (parts = Array.from(segmenter.segment(text), (s) => s.segment)),
        );
      return parts;
    },
  };
}

export function rewriteTarget(
  document: ResumeDocument,
  anchor: EvidenceAnchor,
  bulletId?: string,
  index = rewriteIndex(),
): RewriteTarget {
  const field = fieldFor(document, anchor);
  const fieldHash = hash(field);
  const { source, units, sentences, gaps, orderedItems } = index.field(
    field,
    fieldHash,
  );
  const quote = anchor.excerpt.replace(/\s+/gu, " ").trim();
  const items = source.items.filter((item) => item.id === bulletId);
  if (bulletId && items.length !== 1) throw new Error("The bullet changed.");
  const positions: number[] = [];
  for (
    let at = source.normalized.indexOf(quote);
    quote && at >= 0;
    at = source.normalized.indexOf(quote, at + 1)
  ) {
    if (
      !bulletId ||
      (source.map[at] >= items[0].start &&
        source.map[at + quote.length - 1] < items[0].end)
    )
      positions.push(at);
  }
  const at = positions[0] ?? -1;
  if (!quote || positions.length !== 1)
    throw new Error(
      "The quoted passage is missing or repeated. Open it in Content to edit it directly.",
    );
  if (quote.replace(/^•\s+/u, "").includes("• "))
    throw new Error("Choose a finding affecting one sentence or bullet.");
  const quoteStart = source.map[at],
    quoteEnd = source.map[at + quote.length - 1] + 1;
  const unit = units.find(
    (unit) => unit.start <= quoteStart && unit.end >= quoteEnd,
  );
  if (
    !unit ||
    (!unit.bullet &&
      !index
        .sentences(unit.text.replace(/\s+/gu, " "))
        .some((sentence) => sentence.includes(quote)))
  )
    throw new Error("Choose a finding affecting one sentence or bullet.");
  let start = at,
    end = at + quote.length;
  for (const segment of sentences) {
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
  let rawStart = Math.max(source.map[start], unit.start),
    rawEnd = Math.min(source.map[end - 1] + 1, unit.end);
  // Keep actual paragraph and list boundaries, except a continuation already
  // verified by the shared imported-bullet unit rules.
  for (const gap of gaps) {
    const gapEnd = gap.index + gap[0].length;
    if (
      unit.importedContinuation &&
      gap.index >= unit.start &&
      gapEnd <= unit.end
    )
      continue;
    if (quoteStart < gap.index && quoteEnd > gapEnd)
      throw new Error("Choose a finding affecting one sentence or bullet.");
    if (gapEnd <= quoteStart) rawStart = Math.max(rawStart, gapEnd);
    if (gap.index >= quoteEnd) rawEnd = Math.min(rawEnd, gap.index);
  }
  const item = orderedItems.find(
    (item) => quoteStart >= item.start && quoteStart < item.end,
  );
  if (item) {
    const end = unit.importedContinuation
      ? Math.max(item.end, unit.end)
      : item.end;
    if (quoteEnd > end)
      throw new Error("Choose a finding affecting one sentence or bullet.");
    rawStart = Math.max(rawStart, item.markerEnd);
    rawEnd = Math.min(rawEnd, end);
  }
  while (/\s/u.test(source.text[rawStart] ?? "") && rawStart < rawEnd)
    rawStart++;
  while (/\s/u.test(source.text[rawEnd - 1] ?? "") && rawEnd > rawStart)
    rawEnd--;
  const before = source.text.slice(rawStart, rawEnd);
  if (!before.trim() || before.length > 4000)
    throw new Error("Open this passage in Content to edit it directly.");
  return {
    anchor,
    start: rawStart,
    end: rawEnd,
    before,
    fieldHash,
  };
}

// Historical scores stay immutable. Use stable list IDs to recognize an edited
// bullet even after nearby bullets are moved, added, or independently fixed.
export function compareReviewedPassage(
  original: ResumeDocument,
  current: ResumeDocument,
  anchor: EvidenceAnchor,
  requireWholePassage = false,
) {
  const changed = { status: "changed" as const, currentText: null };
  try {
    const target = rewriteTarget(original, anchor);
    const previous = flatten(fieldFor(original, anchor));
    const latest = flatten(fieldFor(current, anchor));
    const item = previous.items.find(
      (item) => item.markerEnd <= target.start && target.start < item.end,
    );
    const matches = item?.id
      ? latest.items.filter((other) => other.id === item.id)
      : [];
    if (item?.id && matches.length !== 1) return changed;
    const normalize = (text: string) => text.replace(/\s+/gu, " ").trim();
    if (
      requireWholePassage &&
      normalize(anchor.excerpt).replace(/^(?:[•●▪*-]|\d+[.)])\s+/u, "") !==
        normalize(target.before)
    )
      return changed;
    try {
      const now = rewriteTarget(current, anchor, item?.id);
      if (
        normalize(now.before) === normalize(target.before) &&
        (!item?.id ||
          (matches[0].markerEnd <= now.start && now.start < matches[0].end))
      )
        return { status: "available" as const, bulletId: item?.id };
    } catch {
      // The original quote normally disappears after a successful rewrite.
    }
    if (matches.length === 1) {
      const currentText = normalize(
        latest.text.slice(matches[0].markerEnd, matches[0].end),
      );
      return { status: "changed" as const, currentText: currentText || null };
    }
    // For plain text, show the replacement only when both surrounding ranges
    // still match. A removed entry or ambiguous edit has no reliable replacement.
    const prefix = previous.text.slice(0, target.start);
    const suffix = previous.text.slice(target.end);
    if (latest.text.startsWith(prefix) && latest.text.endsWith(suffix)) {
      const currentText = normalize(
        latest.text.slice(prefix.length, latest.text.length - suffix.length),
      );
      if (currentText && currentText.length <= 4000)
        return { status: "changed" as const, currentText };
    }
  } catch {
    // Deleted, hidden, repeated or unsupported writing cannot be safely targeted.
  }
  return changed;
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
  // Restrict the edit to the changed range, retaining the original inline
  // nodes and marks in the common prefix/suffix (including formatted URLs).
  const beforePoints = Array.from(target.before),
    afterPoints = Array.from(replacement);
  let prefix = 0,
    suffix = 0;
  while (
    prefix < beforePoints.length &&
    prefix < afterPoints.length &&
    beforePoints[prefix] === afterPoints[prefix]
  )
    prefix++;
  while (
    suffix < beforePoints.length - prefix &&
    suffix < afterPoints.length - prefix &&
    beforePoints[beforePoints.length - 1 - suffix] ===
      afterPoints[afterPoints.length - 1 - suffix]
  )
    suffix++;
  let editStart = target.start + beforePoints.slice(0, prefix).join("").length;
  let editEnd =
    target.end -
    beforePoints.slice(beforePoints.length - suffix).join("").length;
  let insertedText = afterPoints
    .slice(prefix, afterPoints.length - suffix)
    .join("");
  const links = source.runs.filter(
    (run) =>
      run.node.type === "text" &&
      run.node.marks?.length &&
      run.start < editEnd &&
      run.end > editStart &&
      run.start >= target.start &&
      run.end <= target.end &&
      (run.start !== target.start || run.end !== target.end),
  );
  if (links.length) {
    const chunks: { start: number; end: number; text: string }[] = [];
    let start = target.start,
      cursor = 0;
    for (const run of links) {
      const from = Math.max(run.start, target.start),
        to = Math.min(run.end, target.end);
      const text = source.text.slice(from, to);
      const at = replacement.indexOf(text, cursor);
      if (at < 0 || replacement.indexOf(text, at + 1) >= 0)
        throw new Error("The edit cannot preserve the inline link safely.");
      chunks.push({ start, end: from, text: replacement.slice(cursor, at) });
      start = to;
      cursor = at + text.length;
    }
    chunks.push({ start, end: target.end, text: replacement.slice(cursor) });
    let edited = next;
    for (const chunk of chunks.reverse()) {
      const value = fieldFor(edited, target.anchor);
      const before = flatten(value).text.slice(chunk.start, chunk.end);
      if (before === chunk.text) continue;
      edited = applyRewrite(
        edited,
        {
          ...target,
          start: chunk.start,
          end: chunk.end,
          before,
          fieldHash: hash(value),
        },
        chunk.text,
      );
    }
    return edited;
  }
  const covered = source.runs.reduce(
    (sum, run) =>
      sum +
      Math.max(0, Math.min(editEnd, run.end) - Math.max(editStart, run.start)),
    0,
  );
  if (covered < editEnd - editStart) {
    // Synthetic paragraph separators have no editable inline node. Preserve
    // the existing whole-passage handling for imported paragraph wraps.
    editStart = target.start;
    editEnd = target.end;
    insertedText = replacement;
  }
  let inserted = insertedText.length === 0;
  const touched = new Set<Paragraph>();
  if (editStart === editEnd && insertedText) {
    const boundary =
      source.runs.find(
        (run) => run.start === editStart && run.node.type === "text",
      ) ??
      source.runs.find(
        (run) => run.end === editStart && run.node.type === "text",
      );
    if (boundary?.node.type === "text") {
      const nodes = boundary.paragraph.content ?? [];
      nodes.splice(
        nodes.indexOf(boundary.node) + (boundary.end === editStart ? 1 : 0),
        0,
        { type: "text", text: insertedText },
      );
      return next;
    }
  }
  for (const run of source.runs) {
    if (
      editStart === editEnd &&
      !inserted &&
      run.node.type === "text" &&
      run.start <= editStart &&
      run.end >= editStart
    ) {
      const at = editStart - run.start;
      run.node.text =
        run.node.text.slice(0, at) + insertedText + run.node.text.slice(at);
      inserted = true;
      continue;
    }
    const from = Math.max(0, editStart - run.start);
    const to = Math.min(run.end - run.start, editEnd - run.start);
    if (from >= to) continue;
    touched.add(run.paragraph);
    if (run.node.type === "text") {
      run.node.text =
        run.node.text.slice(0, from) +
        (inserted ? "" : insertedText) +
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

export class RewriteNeedsDetailsError extends Error {
  constructor(
    message: string,
    readonly reason:
      | "negative-claim"
      | "unsupported-wording"
      | "claim-order"
      | "metric-association",
  ) {
    super(message);
  }
}

const numberPattern = /[+−-]?\p{Nd}+(?:[.,٫٬]\p{Nd}+)*(?:[%٪]|\+)?/gu;
const numbers = (text: string) =>
  text.normalize("NFKC").match(numberPattern) ?? [];

const contains = (haystack: string[], needles: string[]) => {
  const remaining = [...haystack];
  return needles.every((needle) => {
    const at = remaining.indexOf(needle);
    if (at < 0) return false;
    remaining.splice(at, 1);
    return true;
  });
};

export function preservesRewriteNumbers(
  before: string,
  detail: string,
  after: string,
) {
  const original = numbers(formatResumeCounts(before)),
    allowed = [...original, ...numbers(formatResumeCounts(detail))],
    proposed = numbers(formatResumeCounts(after));
  return contains(allowed, proposed) && contains(proposed, original);
}

// A conservative vocabulary check is independent of case and sentence
// position. Unrecognized content asks the user; it is never assumed factual.
const stem = (word: string) => {
  if (["app", "apps", "application", "applications"].includes(word))
    return "application";
  return word.replace(/(?:ing|ed|s)$/u, "").replace(/e$/u, "");
};
const words = (text: string) =>
  (text.toLowerCase().match(/[\p{L}][\p{L}\p{N}+#.-]*/gu) ?? []).map((word) =>
    stem(word.replace(/^[.-]+|[.-]+$/g, "")),
  );
const parentheticalParts = (text: string) => {
  if (!text.includes("(")) return [text];
  const parts = [""];
  const opened = [0];
  let start = 0;
  for (const { 0: bracket, index } of text.matchAll(/[()]/gu)) {
    if (bracket === ")" && opened.length === 1) continue;
    parts[opened[opened.length - 1]] += text.slice(start, index) + " ";
    start = index + 1;
    if (bracket === "(") opened.push(parts.push("") - 1);
    else opened.pop();
  }
  parts[opened[opened.length - 1]] += text.slice(start);
  return parts;
};
const splitOutsideParentheses = (text: string, separator: RegExp) => {
  if (!text.includes("(")) return text.split(separator);
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  const delimiters = new RegExp(
    `[()]|(?:${separator.source})`,
    separator.flags + "g",
  );
  for (const match of text.matchAll(delimiters)) {
    const [textMatch, ...captured] = match;
    const { index } = match;
    if (textMatch === "(") depth++;
    else if (textMatch === ")") depth = Math.max(0, depth - 1);
    else if (!depth) {
      parts.push(text.slice(start, index), ...captured);
      start = index + textMatch.length;
    }
  }
  return [...parts, text.slice(start)];
};
const tailoringClauses = (text: string) =>
  splitOutsideParentheses(
    text,
    /\r?\n|[;!?。！？；]|\.(?=\s|$)|\s+[—·]\s+|\bbut\b/iu,
  ).flatMap((sentence) => {
    const clauses: string[] = [];
    for (const part of splitOutsideParentheses(
      sentence,
      /(?<!\p{Nd}),|,(?!\p{Nd})/u,
    )) {
      const clause = part.trim();
      if (!clause) continue;
      const prior = clauses.at(-1);
      const [action] = words(
        clause.replace(/^(?:(?:and|while)\s+)?(?:(?:I|we|they)\s+)?/iu, ""),
      );
      if (
        prior &&
        isNegativeClause(prior) &&
        !isNegativeClause(clause) &&
        !claimActions.has(tailoringTerm(action ?? ""))
      )
        clauses[clauses.length - 1] = prior + ", " + clause;
      else clauses.push(clause);
    }
    return clauses;
  });

// Contraction stems below are intentional regex fragments.
// cspell:ignore didn doesn wasn weren
const negation =
  /(?<!\p{L})(?:no|none|not|never|without|cannot|can['’]t|didn['’]t|doesn['’]t|isn['’]t|wasn['’]t|weren['’]t|won['’]t|не|нет|без|никогда|لم|لن|لا)(?!\p{L})/giu;
const hasNegation = (clause: string) => clause.search(negation) >= 0;
const isNegativeClause = (clause: string) =>
  hasNegation(parentheticalParts(clause)[0]);
const summaryClauses = (text: string) =>
  tailoringClauses(text).flatMap((clause) =>
    splitOutsideParentheses(clause, /\bwhile\b/iu).flatMap((part) => {
      const parts = splitOutsideParentheses(part, /\s+and\s+/iu);
      // A new negation starts a separate claim. Keep the scope of an
      // existing negation across coordinated objects and actions.
      const boundary = parts.findIndex(isNegativeClause);
      return boundary > 0
        ? [
            parts.slice(0, boundary).join(" and "),
            parts.slice(boundary).join(" and "),
          ]
        : [part];
    }),
  );

const tailoringGrammar = new Set(
  words("a an the this that I my did do does was were is are"),
);
const creationVerbs = new Set(words("build built create created creating"));
const tailoringTerm = (word: string) =>
  creationVerbs.has(word) ? "build" : word;

const claimActions = new Set(
  words(
    "build built create created developed maintained improved implemented authored reduced increased decreased cut raised lowered saved generated supported delivered managed lead led processed handled trained used worked monitored wrote designed tested deployed",
  ).map(tailoringTerm),
);
const claimModifiers = ["with", "using"];
const relativeScope = new Set(words("that who whom whose which where when"));
const conditionalScope = new Set(
  words("if unless whether so exclude excluding except"),
);
const subordinateScope = new Set(
  words(
    "after although before because if once since unless until whereas whether",
  ),
);
const objectBoundaries = new Set([
  ...claimModifiers,
  ...words(
    "about across against among at between by during for from in of on over per through to under via within without",
  ),
]);
const hasSubordinateScope = (part: string) =>
  part
    .split(" ")
    .some(
      (term) =>
        relativeScope.has(term) ||
        subordinateScope.has(term) ||
        conditionalScope.has(term),
    );
const hasPurposeScope = (part: string) =>
  part
    .split(" ")
    .some(
      (term, index, terms) =>
        (term === "to" || term === "for") &&
        /^\p{L}/u.test(terms[index + 1] ?? ""),
    );
const hasParticipialScope = (part: string) =>
  part
    .split(/\s+/u)
    .some(
      (term, index, terms) =>
        index > 1 &&
        /^\p{L}+(?<!ed|ing)[^\p{L}]*$/iu.test(terms[index - 1]) &&
        /^\p{L}+ing[^\p{L}]*$/iu.test(term),
    );
const hasParentheticalScope = (supplements: string[]) =>
  supplements.some((part) => /^\s*\p{L}+ing\b|\p{Nd}/iu.test(part));
const quantifiedSummaryClaims = (
  signature: string,
  clause: string,
  signatureOf: (text: string) => string,
) => {
  const rawParts = splitOutsideParentheses(clause, /\s+(and|while)\s+/iu);
  const [first, ...rest] = rawParts.map(signatureOf);
  const claims = [first];
  const counted = () => claims.filter((claim) => numbers(claim).length);
  const whole = (retainClaims = false) => ({
    complete: signature,
    claims: retainClaims ? counted() : [],
  });
  const quantifiedAction = (part: string, raw: string) => {
    const [action, , ...object] = part.split(" ");
    // Action-shaped words can modify the counted noun, as in "automated test tools".
    return claimActions.has(action) &&
      /^\S+ \p{Nd}+ \p{L}/u.test(part) &&
      numbers(part).length === 1 &&
      !hasSubordinateScope(part) &&
      !hasPurposeScope(part) &&
      !hasParticipialScope(raw) &&
      !object.some((term) => objectBoundaries.has(term))
      ? action
      : undefined;
  };
  const firstAction = quantifiedAction(first, rawParts[0]);
  let sharedAction = firstAction;
  for (let i = 0; i < rest.length; i += 2) {
    const connector = rest[i];
    const part = rest[i + 1];
    const raw = rawParts[i + 2] ?? "";
    if (claimActions.has(part.split(" ")[0])) {
      const prior = claims[claims.length - 1];
      const startsPastAction =
        /^(?:I\s+)?(?:\p{L}+ed|built|led|wrote)\b/iu.test(raw);
      const explicitSubject = /^I\s+/iu.test(raw);
      if (
        prior.split(" ").some((term) => conditionalScope.has(term)) ||
        (!explicitSubject &&
          (hasSubordinateScope(prior) ||
            hasParticipialScope(rawParts[i] ?? ""))) ||
        (!explicitSubject && hasPurposeScope(prior) && !startsPastAction)
      )
        return whole();
      claims.push(part);
      sharedAction = quantifiedAction(part, raw);
    } else if (
      connector === "and" &&
      sharedAction &&
      /^\p{Nd}+ \p{L}/u.test(part)
    ) {
      const claim = `${sharedAction} ${part}`;
      if (!quantifiedAction(claim, raw)) return whole(true);
      claims.push(claim);
    } else return whole();
  }
  return { complete: undefined, claims: counted() };
};

const preservesTailoringMetrics = (
  before: string,
  after: string,
  summary: boolean,
) => {
  if (!numbers(after).length) return true;
  const tokens = new RegExp(
    `${numberPattern.source}|[()]|[\\p{L}][\\p{L}\\p{N}+#.-]*`,
    "gu",
  );
  const clauses = summary ? summaryClauses : tailoringClauses;
  const signatureOf = (clause: string) =>
    [...clause.matchAll(tokens)]
      .flatMap(([token]) =>
        token === "(" ||
        token === ")" ||
        numbers(token)[0] === token ||
        (summary && token.toLowerCase() === "using")
          ? [token.toLowerCase()]
          : words(token).map(tailoringTerm),
      )
      .filter(
        (term) =>
          !tailoringGrammar.has(term) || (summary && relativeScope.has(term)),
      )
      .join(" ");
  const signatures = (text: string) =>
    clauses(text.normalize("NFKC"))
      .filter((clause) => numbers(clause).length)
      .map((clause) => {
        const signature = signatureOf(clause);
        if (!summary)
          return {
            complete: undefined,
            claims: [signature],
            scoped: false,
            strictClaims: true,
          };
        const [main, ...supplements] = parentheticalParts(clause);
        const scoped = hasParentheticalScope(supplements);
        // The supplement matches only as part of the full text. The main
        // clause can also support independent claims outside the parentheses.
        const { complete, claims } = scoped
          ? quantifiedSummaryClaims(signatureOf(main), main, signatureOf)
          : quantifiedSummaryClaims(signature, clause, signatureOf);
        const matchSignature = (claim: string) =>
          claim
            .split(" ")
            .filter((term) => term !== "that")
            .join(" ");
        return {
          complete: scoped
            ? matchSignature(signature)
            : complete === undefined
              ? undefined
              : matchSignature(complete),
          claims: claims.map(matchSignature),
          scoped,
          strictClaims: complete !== undefined,
        };
      });
  const evidenceGroups = signatures(before);
  const proposals = signatures(after).flatMap(({ complete, claims }) =>
    complete === undefined ? claims : [complete],
  );
  const consumed = new Set<number>();
  const supportedByClaims = (pending: string[]) => {
    const evidenceClaims = evidenceGroups.flatMap(
      ({ complete, claims, scoped, strictClaims }, i) => {
        if (consumed.has(i)) return [];
        if (claims.length)
          return claims.map((source) => ({
            source,
            exact: strictClaims,
          }));
        return complete === undefined
          ? []
          : [{ source: complete, exact: scoped }];
      },
    );
    const matches = pending.map((proposed) =>
      evidenceClaims.flatMap(({ source, exact }, index) =>
        source === proposed ||
        (summary &&
          !exact &&
          numbers(source).length === numbers(proposed).length &&
          claimModifiers.some((connector) =>
            source.startsWith(`${proposed} ${connector} `),
          ))
          ? [index]
          : [],
      ),
    );
    const assigned = new Map<number, number>();
    const assign = (proposal: number, visited: Set<number>): boolean => {
      for (const index of matches[proposal]) {
        if (visited.has(index)) continue;
        visited.add(index);
        const prior = assigned.get(index);
        if (prior === undefined || assign(prior, visited)) {
          assigned.set(index, proposal);
          return true;
        }
      }
      return false;
    };
    return matches.every((_, index) => assign(index, new Set()));
  };
  // Whole matches with no components already participate in the ordinary
  // matching. A mixed group can be used whole only by consuming all its slots.
  const choices = proposals.map((proposal) =>
    evidenceGroups.flatMap(({ complete, claims }, i) =>
      complete === proposal && claims.length ? [i] : [],
    ),
  );
  const pending = proposals.filter((_, i) => !choices[i].length);
  const ambiguous = proposals.flatMap((proposal, i) =>
    choices[i].length ? [{ proposal, groups: choices[i] }] : [],
  );
  const supported = (index: number): boolean => {
    if (!supportedByClaims(pending)) return false;
    if (index === ambiguous.length) return true;
    const { proposal, groups } = ambiguous[index];
    pending.push(proposal);
    if (supported(index + 1)) return true;
    pending.pop();
    const tried = new Set<string>();
    for (const group of groups) {
      if (consumed.has(group)) continue;
      const { claims, strictClaims } = evidenceGroups[group];
      const signature = JSON.stringify([claims, strictClaims]);
      if (tried.has(signature)) continue;
      tried.add(signature);
      consumed.add(group);
      if (supported(index + 1)) return true;
      consumed.delete(group);
    }
    return false;
  };
  return supported(0);
};

export function validateRewriteVocabulary(
  before: string,
  detail: string,
  after: string,
  tailoring?: "passage" | "summary",
) {
  const neutral = words(
    "a an the this that these those I my and or to of for with by in on at from into through using use applied apply reduced reduce built build developed develop maintained maintain improved improve implemented implement authored author created create worked work was were is are as it its their our which while",
  );
  const clauses = (text: string) =>
    tailoring === "summary"
      ? summaryClauses(text)
      : tailoring === "passage"
        ? tailoringClauses(text)
        : text.split(/[,;!?]|\.(?=\s|$)/u);
  const polarityClauses = (text: string) =>
    tailoring ? clauses(text).flatMap(parentheticalParts) : clauses(text);
  const negativeClaims = (text: string, mainOnly = false) =>
    (mainOnly
      ? clauses(text).map((clause) => parentheticalParts(clause)[0])
      : polarityClauses(text)
    )
      .filter(hasNegation)
      .map((clause) => words(clause).join(" "));
  const originalNegative = negativeClaims(before);
  const proposedNegative = negativeClaims(after);
  const promotedNegative =
    tailoring !== undefined &&
    originalNegative.length > 0 &&
    (() => {
      const terms = (clause: string) =>
        words(clause.replace(negation, ""))
          .filter((word) => !tailoringGrammar.has(word))
          .map(tailoringTerm);
      const sourceNegative = polarityClauses(before)
        .filter(hasNegation)
        .flatMap((clause) => clause.split(/\b(?:and|or)\b/iu).map(terms));
      const sourcePositive = polarityClauses(before)
        .filter((clause) => !hasNegation(clause))
        .map(terms);
      const positiveClaims = new Set(
        sourcePositive.map((source) => source.join(" ")),
      );
      const supportedTerms = new Set([
        ...sourcePositive.flat(),
        ...terms(detail),
        ...neutral.map(tailoringTerm),
      ]);
      const restrictedTerms = new Set(
        sourceNegative.flat().filter((term) => !supportedTerms.has(term)),
      );
      return polarityClauses(after)
        .filter((clause) => !hasNegation(clause))
        .some((clause) => {
          if (positiveClaims.has(terms(clause).join(" "))) return false;
          return clause.split(/\b(?:and|while)\b/iu).some((part) => {
            const proposed = terms(part);
            return (
              proposed.length > 0 &&
              (proposed.some((term) => restrictedTerms.has(term)) ||
                sourceNegative.some(
                  (source) =>
                    contains(source, proposed) ||
                    (source.length > 0 && contains(proposed, source)),
                ))
            );
          });
        });
    })();
  const changesNegation = tailoring
    ? !contains(originalNegative, proposedNegative) ||
      (tailoring === "passage" &&
        negativeClaims(before, true).join("|") !==
          negativeClaims(after, true).join("|"))
    : originalNegative.join("|") !== proposedNegative.join("|");
  if (promotedNegative || changesNegation)
    throw new RewriteNeedsDetailsError(
      "The suggestion changes a negative statement. Please confirm what you did or did not do.",
      "negative-claim",
    );
  const allowedWords = new Set([...words(before + " " + detail), ...neutral]);
  if (words(after).some((word) => !allowedWords.has(word)))
    throw new RewriteNeedsDetailsError(
      "The suggestion needs details your resume does not confirm. What specific facts should this passage include?",
      "unsupported-wording",
    );
  if (
    tailoring &&
    !preservesTailoringMetrics(before, after, tailoring === "summary")
  )
    throw new RewriteNeedsDetailsError(
      "Please confirm which result each number describes so AI can keep the facts correct.",
      "metric-association",
    );
}

export function validateRewriteFacts(
  before: string,
  detail: string,
  after: string,
) {
  before = formatResumeCounts(before);
  after = formatResumeCounts(after);
  if (!preservesRewriteNumbers(before, detail, after))
    throw new Error(
      "The suggestion changed a number. Try again or edit the passage yourself.",
    );
  validateRewriteVocabulary(before, detail, after);
  // Vocabulary membership alone cannot preserve who did what. Keep the ordered
  // claim terms and their counts, allowing grammatical edits, supported added
  // details, and movement of an explicit tool phrase around the same action.
  const claimGrammar = new Set(
    words(
      "a an the this that these those I my to of for with by in on at from into through was were is are as it its their our which while",
    ),
  );
  const useWords = new Set(words("use used using apply applied"));
  const claimTerms = (text: string) =>
    words(
      text
        .replace(/\s+/gu, " ")
        .replace(
          /\b(?:used|applied)\s+([^.!?\n]+?)(?:,\s*(?=(?:reducing|increasing|improving)\b)|\s+to\s+)([^.!?\n]+)/giu,
          "$2 using $1",
        ),
    )
      .map((word) => (useWords.has(word) ? "use" : word))
      .filter((word) => !claimGrammar.has(word));
  const sentenceClaims = (text: string) =>
    Array.from(
      new Intl.Segmenter("en", { granularity: "sentence" }).segment(
        text.replace(/\s+/gu, " ").trim(),
      ),
      ({ segment }) => claimTerms(segment),
    ).filter((terms) => terms.length > 0);
  const priorClaims = sentenceClaims(before);
  const suppliedClaims = sentenceClaims(detail);
  const extraTerms = claimTerms(detail);
  const unsupportedClaim = sentenceClaims(after).some((proposed) => {
    const match = priorClaims.findIndex((prior) => {
      let position = 0;
      for (const word of proposed) if (word === prior[position]) position++;
      return (
        position === prior.length &&
        contains(
          [...prior, ...extraTerms, ...(extraTerms.length ? ["and"] : [])],
          proposed,
        )
      );
    });
    if (match >= 0) {
      priorClaims.splice(match, 1);
      return false;
    }
    const supplied = suppliedClaims.findIndex(
      (terms) => terms.join("|") === proposed.join("|"),
    );
    if (supplied >= 0) {
      suppliedClaims.splice(supplied, 1);
      return false;
    }
    return true;
  });
  if (unsupportedClaim || priorClaims.length > 0)
    throw new RewriteNeedsDetailsError(
      "The suggestion may change who did what or the meaning of a result. Please confirm the exact contribution and outcome.",
      "claim-order",
    );
  // Bind each metric to its clause. Multiple metrics in one clause require
  // unchanged wording or an explicitly supplied clause: swapping values is not
  // a harmless rewrite. Conservative failures ask for confirmation of facts.
  const clauses = (text: string) =>
    text
      .split(/[,;!?]|\.(?=\s|$)|\b(?:and|while)\b/iu)
      .filter((clause) => numbers(clause).length);
  // Action and directional words carry the meaning of a metric. Only omit
  // grammatical words here, even when a verb is allowed as general wording.
  const metricGrammar = new Set(
    words(
      "a an the this that these those I my and or of for with in on into through was were is are as it its their our which while",
    ),
  );
  const signature = (text: string) =>
    words(
      text
        .replace(/^(?:used|using)\s+.+?\s+to\s+/iu, "")
        .replace(/\b(?:using|with|through)\s+[^,;.!?]+/giu, ""),
    )
      .filter((word) => !metricGrammar.has(word))
      .join(" ");
  const originals = clauses(before + ";" + detail);
  if (
    clauses(after).some((clause) => {
      const match = originals.findIndex((source) => {
        const relation = (value: string) =>
          [
            ...value.matchAll(
              /\b(by|to|from|at|over|under|about|approximately)\s+(?=[+−-]?\p{Nd})/giu,
            ),
          ]
            .map((match) => match[1].toLowerCase())
            .join("|");
        if (relation(source) !== relation(clause)) return false;
        if (numbers(source).join("|") !== numbers(clause).join("|"))
          return false;
        if (numbers(clause).length > 1)
          return source.trim().toLowerCase() === clause.trim().toLowerCase();
        const phrase = signature(source).split(" ");
        const target = signature(clause).split(" ");
        if (!phrase[0])
          return source.trim().toLowerCase() === clause.trim().toLowerCase();
        return target.some((_, offset) =>
          phrase.every((term, part) => target[offset + part] === term),
        );
      });
      if (match < 0) return true;
      originals.splice(match, 1);
      return false;
    })
  )
    throw new RewriteNeedsDetailsError(
      "Please confirm which result each number describes so AI can keep the facts correct.",
      "metric-association",
    );
  const urls = (text: string) =>
    linkedTextParts(text).flatMap((part) => (part.href ? [part.href] : []));
  if (
    !contains(urls(after), urls(before)) ||
    !contains(urls(before + " " + detail), urls(after))
  )
    throw new Error("The suggestion changed a link.");
  if (!after.trim() || /\[[^\]]+\]/u.test(after))
    throw new Error(
      "The suggestion needs information that has not been supplied.",
    );
}
