import type {
  RichBlock,
  RichText,
} from "../../../../packages/contracts/resume-content";

// Keep deliberate list, label, blank-line and completed-paragraph boundaries.
// Other line breaks are wrapping within a thought, regardless of capitalization.
const unwrapReviewLines = (value: string) => {
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  const result: string[] = [];
  const label = /^[^:]{1,50}:\s/u;
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+/gu, " ").trim();
    const previous = result.at(-1);
    if (
      previous &&
      line &&
      !/^(?:[•●▪*-]\s|\d+[.)]\s)/u.test(line) &&
      !label.test(line) &&
      !label.test(previous) &&
      !/[.!?;:…。！？][”’"')\]]?$/u.test(previous)
    )
      result[result.length - 1] = `${previous} ${line}`;
    else result.push(line);
  }
  return result.join("\n").trim();
};

const paragraphText = (block: Extract<RichBlock, { type: "paragraph" }>) =>
  (block.content ?? [])
    .map((inline) => (inline.type === "text" ? inline.text : " "))
    .join("")
    .replace(/\s+/gu, " ")
    .trim();

const reviewBlocks = (blocks: RichBlock[]): string =>
  blocks
    .map((block) => {
      if (block.type === "paragraph") return paragraphText(block);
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

export function reviewPartEdges(text: string, parts: string[]) {
  const boundaries = new Set([0, text.length]);
  for (const segment of new Intl.Segmenter("en", {
    granularity: "sentence",
  }).segment(text.replace(/\n/g, " "))) {
    boundaries.add(segment.index + segment.segment.trimEnd().length);
    boundaries.add(segment.index + segment.segment.length);
  }
  for (const boundary of text.matchAll(
    /\n\s*\n|\n(?=\s*(?:[•●▪*-]\s|\d+[.)]\s|[^:\n]{1,50}:\s))/gu,
  )) {
    boundaries.add(boundary.index);
    boundaries.add(boundary.index + boundary[0].length);
  }
  let cursor = 0;
  return parts.map((part) => {
    const start = text.indexOf(part, cursor);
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
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  while (remaining.length > limit) {
    let end = 0;
    for (const segment of segmenter.segment(remaining.replace(/\n/g, " "))) {
      const boundary = segment.index + segment.segment.trimEnd().length;
      if (boundary > limit) break;
      if (boundary > 0) end = boundary;
    }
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
