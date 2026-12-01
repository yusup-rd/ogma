const actionStart =
  /^(?:built|developed|created|designed|implemented|maintained|improved|reduced|increased|led|managed|worked|applied|used|supported|handled|wrote|authored|organized)\b/iu;
const continuesResumeBullet = (previous, line) =>
  Boolean(previous.trim()) &&
  Boolean(line.trim()) &&
  !/[.!?;:…。！？][”’"')\]]?$/u.test(previous.trimEnd()) &&
  !actionStart.test(line) &&
  !/^(?:[•●▪*-]\s|\d+[.)]\s|[^:\n]{1,50}:(?:\s|$))/u.test(line) &&
  (/^\p{Ll}/u.test(line) ||
    (/(?:^|\s)[\p{Lu}\p{N}][\p{Lu}\p{N}.-]{1,}$/u.test(previous.trimEnd()) &&
      /^\p{Lu}/u.test(line) &&
      /(?:\b\d{4}\b|\([\p{Lu}\p{N}]{2,}\))/u.test(line)) ||
    /(?:[,]|\b(?:and|or|the|a|an|for|with|in|of|to|by))\s*$/iu.test(previous));
const paragraphText = (block) =>
  (block.content ?? [])
    .map((node) => (node.type === "text" ? node.text : " "))
    .join("")
    .trim();

// Join detected wrapping only during import. Render copies retain authored boundaries.
function resumeFlowBlocks(blocks, imported = false) {
  const result = [];
  for (const original of blocks) {
    const block = globalThis.structuredClone(original);
    if (block.type !== "paragraph") {
      for (const item of block.content)
        item.content = resumeFlowBlocks(item.content, imported);
      result.push(block);
      continue;
    }
    const previous = result.at(-1);
    const tail =
      previous && previous.type !== "paragraph"
        ? previous.content.at(-1)?.content.at(-1)
        : undefined;
    if (
      imported &&
      tail?.type === "paragraph" &&
      (tail.content?.length ?? 0) + (block.content?.length ?? 0) + 1 <= 500 &&
      continuesResumeBullet(paragraphText(tail), paragraphText(block))
    )
      tail.content = [
        ...(tail.content ?? []),
        { type: "text", text: " " },
        ...(block.content ?? []),
      ];
    else result.push(block);
  }
  return result;
}
module.exports = { continuesResumeBullet, resumeFlowBlocks };
