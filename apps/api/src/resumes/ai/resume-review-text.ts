import type {
  RichBlock,
  RichText,
} from "../../../../../packages/contracts/resume-content";

const contextLabel =
  /^(?:tech|technology|technologies|tech\s*stack|stack|links?|tools|skills)\s*:(?:\s|$)/iu;
const accomplishmentStart =
  /^(?:built|developed|created|designed|implemented|maintained|improved|reduced|increased|led|managed|worked|applied|used|supported|handled|wrote|authored|organized|automated)\b/iu;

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
    // Keep metadata together, separated from the preceding writing.
    if (contextLabel.test(line)) {
      while (result.at(-1) === "") result.pop();
      if (result.length && !context) result.push("");
    }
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
    context = !line
      ? context
      : context && contextContinuation(context, line)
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

const reviewBlocks = (blocks: RichBlock[], listItem = false): string =>
  blocks
    .map((block, index) => {
      const previous = blocks[index - 1];
      const separator =
        index === 0
          ? ""
          : listItem ||
              (block.type !== "paragraph" &&
                previous?.type === "paragraph" &&
                contextLabel.test(paragraphText(previous)) &&
                /^[^:\n]+:\s*$/u.test(paragraphText(previous)))
            ? "\n"
            : "\n\n";
      if (block.type === "paragraph") {
        return separator + paragraphText(block);
      }
      return (
        separator +
        block.content
          .map((item, index) => {
            const marker =
              block.type === "orderedList"
                ? `${(block.attrs?.start ?? 1) + index}.`
                : "•";
            return `${marker} ${reviewBlocks(item.content, true)}`;
          })
          .join("\n")
      );
    })
    .join("")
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
  let contextScope = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const start = offset + raw.indexOf(line);
    const end = start + line.length;
    const last = units.at(-1);
    const value = line.replace(/^(?:[•●▪*-]|\d+[.)])\s+/u, "");
    const contextBullet: boolean =
      contextScope &&
      bullet.test(line) &&
      /^[\p{L}\p{N}+#./-]+(?:\s+[\p{L}\p{N}+#./-]+)*[,]?$/u.test(value) &&
      !accomplishmentStart.test(value);
    const continuesContext = Boolean(
      !separated && last?.contextOnly && contextContinuation(last.text, line),
    );
    const importedContinuation = false;
    if (!line) {
      separated = true;
      contextScope = false;
    } else if (
      last &&
      !separated &&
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
    }
    offset += raw.length + 1;
  }
  return units;
}
