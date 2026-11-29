import type {
  RichBlock,
  RichText,
} from "../../../../../packages/contracts/resume-content";

const contextLabel =
  /^(?:tech|technology|technologies|tech\s*stack|stack|links?|tools|skills)\s*:(?:\s|$)/iu;
const accomplishmentStart =
  /^(?:built|developed|created|designed|implemented|maintained|improved|reduced|increased|led|managed|worked|applied|used|supported|handled|wrote|authored|organized)\b/iu;
const continuesImportedBullet = (previous: string, line: string) =>
  Boolean(line.trim()) &&
  !/[.!?;:…。！？][”’"')\]]?$/u.test(previous.trimEnd()) &&
  !accomplishmentStart.test(line) &&
  !/^(?:[•●▪*-]\s|\d+[.)]\s|[^:\n]{1,50}:(?:\s|$))/u.test(line) &&
  (/^\p{Ll}/u.test(line) ||
    // Imported award titles can continue after a university acronym. Require
    // a dated title/acronym cue rather than joining any capitalized paragraph.
    (/(?:^|\s)[\p{Lu}\p{N}][\p{Lu}\p{N}.-]{1,}$/u.test(previous.trimEnd()) &&
      /^\p{Lu}/u.test(line) &&
      /(?:\b\d{4}\b|\([\p{Lu}\p{N}]{2,}\))/u.test(line)) ||
    /(?:[,]|\b(?:and|or|the|a|an|for|with|in|of|to|by))\s*$/iu.test(previous));
const contextContinuation = (context: string, line: string) =>
  Boolean(line) &&
  !accomplishmentStart.test(line) &&
  !/^(?:[•●▪*-]\s|\d+[.)]\s|[^:\n]{1,50}:(?:\s|$))/u.test(line) &&
  !/[.!?;:。！？]$/u.test(line) &&
  (/^[^:\n]{1,50}:\s*$/u.test(context) ||
    /[,|]\s*$/u.test(context) ||
    /^[\p{L}\p{N}+#./-]+[,]?$/u.test(line));

// Keep deliberate list, label, blank-line and completed-paragraph boundaries.
// Other line breaks are wrapping within a thought, regardless of capitalization.
const unwrapReviewLines = (value: string) => {
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  const result: string[] = [];
  const label = /^[^:]{1,50}:(?:\s|$)/u;
  let context: string | null = null;
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+/gu, " ").trim();
    const previous = result.at(-1);
    if (
      previous &&
      line &&
      !/^(?:[•●▪*-]\s|\d+[.)]\s)/u.test(line) &&
      !label.test(line) &&
      !label.test(previous) &&
      !context &&
      !/[.!?;:…。！？][”’"')\]]?$/u.test(previous)
    )
      result[result.length - 1] = `${previous} ${line}`;
    else result.push(line);
    context =
      context && contextContinuation(context, line)
        ? `${context}\n${line}`
        : contextLabel.test(line)
          ? line
          : null;
  }
  return result.join("\n").trim();
};

const paragraphText = (block: Extract<RichBlock, { type: "paragraph" }>) =>
  (block.content ?? [])
    .map((inline) => (inline.type === "text" ? inline.text : "\n"))
    .join("")
    .trim();

const reviewBlocks = (blocks: RichBlock[]): string =>
  blocks
    .map((block, index) => {
      if (block.type === "paragraph") {
        const previous = blocks[index - 1];
        const text = paragraphText(block);
        const previousText =
          previous && previous.type !== "paragraph"
            ? reviewBlocks(previous.content.at(-1)?.content ?? [])
            : "";
        return `${previous && previous.type !== "paragraph" && !continuesImportedBullet(previousText, text) ? "\n" : ""}${text}`;
      }
      return block.content
        .map((item, index) => {
          const marker =
            block.type === "orderedList"
              ? `${(block.attrs?.start ?? 1) + index}.`
              : "•";
          return `${marker} ${reviewBlocks(item.content)}`;
        })
        .join("\n");
    })
    .join("\n")
    .trim();

// Imported lines can start with any letter, numeral or proper name. Keep the
// whole entry as context instead of guessing boundaries from capitalization.
// Explicit list items retain markers and line breaks. The CV stays untouched.
export function reviewParagraphs(text: RichText): string[] {
  const context = unwrapReviewLines(reviewBlocks(text.content ?? []));
  return context ? [context] : [];
}

export function reviewUnits(text: string) {
  const units: {
    text: string;
    start: number;
    end: number;
    bullet: boolean;
    contextOnly: boolean;
    importedContinuation: boolean;
  }[] = [];
  const label = /^[^:\n]{1,50}:(?:\s|$)/u;
  const bullet = /^(?:[•●▪*-]\s|\d+[.)]\s)/u;
  let offset = 0;
  let previousLabel = false;
  let separated = true;
  let blankLines = 0;
  let contextScope = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const start = offset + raw.indexOf(line);
    const end = start + line.length;
    const last = units.at(-1);
    const value = line.replace(/^(?:[•●▪*-]|\d+[.)])\s+/u, "");
    const contextBullet: boolean =
      contextScope && bullet.test(line) && contextContinuation("Tools:", value);
    const continuesContext = Boolean(
      last?.contextOnly && contextContinuation(last.text, line),
    );
    const importedContinuation = Boolean(
      last?.bullet &&
      separated &&
      blankLines === 1 &&
      !last.contextOnly &&
      continuesImportedBullet(last.text, line),
    );
    if (!line) {
      blankLines++;
      separated = true;
      contextScope = false;
    } else if (
      last &&
      (!separated || importedContinuation) &&
      !bullet.test(line) &&
      !label.test(line) &&
      ((!previousLabel && !last.contextOnly) || continuesContext)
    ) {
      last.text = text.slice(last.start, end);
      last.end = end;
      last.importedContinuation ||= importedContinuation;
    } else
      units.push({
        text: line,
        start,
        end,
        bullet: bullet.test(line),
        contextOnly: contextLabel.test(value) || contextBullet,
        importedContinuation: false,
      });
    if (line)
      contextScope = Boolean(
        (contextLabel.test(value) && /^[^:\n]+:\s*$/u.test(value)) ||
        contextBullet ||
        continuesContext,
      );
    previousLabel = label.test(line);
    if (line) {
      separated = false;
      blankLines = 0;
    }
    offset += raw.length + 1;
  }
  return units;
}

function reviewBoundaries(text: string) {
  const boundaries = new Set([0, text.length]);
  for (const unit of reviewUnits(text)) {
    boundaries.add(unit.start);
    boundaries.add(unit.end);
    for (const segment of new Intl.Segmenter("en", {
      granularity: "sentence",
    }).segment(unit.text.replace(/\n/g, " "))) {
      boundaries.add(
        unit.start + segment.index + segment.segment.trimEnd().length,
      );
      boundaries.add(unit.start + segment.index + segment.segment.length);
    }
  }
  return boundaries;
}

export function reviewPartEdges(value: string, parts: string[]) {
  const text = unwrapReviewLines(value);
  const boundaries = reviewBoundaries(text);
  let cursor = 0;
  return parts.map((part) => {
    const start = text.indexOf(part, cursor);
    if (start < 0)
      throw new Error("Review part does not match normalized text.");
    const end = start + part.length;
    cursor = end;
    // Whitespace at a split is not itself a thought boundary.
    const previous = text.slice(0, start).trimEnd().length;
    return {
      ...(!boundaries.has(start) && !boundaries.has(previous)
        ? { partialStart: true }
        : {}),
      ...(!boundaries.has(end) ? { partialEnd: true } : {}),
    };
  });
}

// Keep contiguous context, preferring sentence boundaries when a request part
// fills up. Very long sentences continue at a word or Unicode boundary.
export function splitReviewParagraph(value: string, limit = 600): string[] {
  if (!Number.isInteger(limit) || limit < 2)
    throw new RangeError(
      "Review part length must be an integer of at least 2.",
    );
  let remaining = unwrapReviewLines(value);
  const parts: string[] = [];
  while (remaining.length > limit) {
    let end = 0;
    for (const boundary of reviewBoundaries(remaining))
      if (boundary > end && boundary <= limit) end = boundary;
    if (!end)
      end = Math.max(
        remaining.lastIndexOf(" ", limit),
        remaining.lastIndexOf("\n", limit),
      );
    if (end <= 0) {
      end = limit;
      const last = remaining.charCodeAt(end - 1);
      if (last >= 0xd800 && last <= 0xdbff) end--;
    }
    parts.push(remaining.slice(0, end).trimEnd());
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining) parts.push(remaining);
  return parts;
}
