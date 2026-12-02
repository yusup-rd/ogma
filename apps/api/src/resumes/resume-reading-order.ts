import type { EvidenceAnchor } from "@ogma/contracts/resume-report";
import type { PdfReadingPage, ReadingUnit } from "../imports/pdf-reading-data";
import { truncateReportExcerpt } from "./resume-report-content";

const textKey = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const collapsed = (values: string[]) =>
  values.filter((value, index) => value !== values[index - 1]);

export interface ReadingOrderResult {
  rating: number | null;
  reason: string;
  evidence: EvidenceAnchor[];
}

// Match by page, measured region AND complete text. Repeated titles in different
// regions are safe; overlapping regions and incomplete alignment are not guessed.
export function inspectReadingOrder(
  units: ReadingUnit[] = [],
  pages: PdfReadingPage[] = [],
): ReadingOrderResult {
  const unknown = (reason: string): ReadingOrderResult => ({
    rating: null,
    reason,
    evidence: [],
  });
  if (units.length < 2 || !pages.length)
    return unknown(
      "Entry and column reading order was not assessed: measured PDF runs and at least two rendered text units are required.",
    );
  if (new Set(pages.map((page) => page.page)).size !== pages.length)
    return unknown(
      "Entry and column reading order was not assessed: duplicate extracted pages make alignment ambiguous.",
    );
  let incompleteReason = units.some(
    (unit) => !pages.some((page) => page.page === unit.page),
  )
    ? "Extracted pages do not cover every rendered text region."
    : undefined;
  const evidence: EvidenceAnchor[] = [];
  let extractionFailed = false;
  let tagsFailed = false;
  let tagsMissing = false;
  let count = 0;
  pageLoop: for (const page of pages) {
    const expected = units
      .filter((unit) => unit.page === page.page && textKey(unit.text))
      .sort((a, b) => a.column - b.column || a.order - b.order);
    if (!expected.length) continue;
    const mapped: { unit: ReadingUnit; run: PdfReadingPage["runs"][number] }[] =
      [];
    for (const run of page.runs) {
      if (!textKey(run.text)) continue;
      if (
        run.direction !== "ltr" ||
        (run.transform &&
          (Math.abs(run.transform[1]) > 0.01 ||
            Math.abs(run.transform[2]) > 0.01))
      ) {
        incompleteReason ??= `Page ${page.page} includes an unsupported text direction.`;
        continue pageLoop;
      }
      const centerX = run.x + run.width / 2;
      const centerY = run.y + run.height / 2;
      const candidates = expected.filter(
        (unit) =>
          centerX >= unit.x - 1 &&
          centerX <= unit.x + unit.width + 1 &&
          centerY >= unit.y - 2 &&
          centerY <= unit.y + unit.height + 2,
      );
      if (candidates.length > 1) {
        incompleteReason ??= `Overlapping text regions on page ${page.page} make alignment ambiguous.`;
        continue pageLoop;
      }
      if (candidates.length === 1) mapped.push({ unit: candidates[0], run });
    }
    for (const unit of expected) {
      const actual = mapped
        .filter((item) => item.unit === unit)
        .map((item) => textKey(item.run.text))
        .join("");
      if (actual !== textKey(unit.text)) {
        // A missing word is text-loss evidence, not proof of wrong order.
        // Even a character permutation may be a parser substitution: defer it.
        incompleteReason ??= `Complete text alignment could not be verified on page ${page.page}. Text preservation is checked separately.`;
        continue pageLoop;
      }
    }
    const expectedIds = expected.map((unit) => unit.id);
    if (new Set(expectedIds).size !== expectedIds.length) {
      incompleteReason ??= `Repeated source fragments on page ${page.page} are ambiguous.`;
      continue pageLoop;
    }
    count += expected.length;
    const streamIds = collapsed(mapped.map((item) => item.unit.id));
    const streamWrong = streamIds.join(",") !== expectedIds.join(",");
    extractionFailed ||= streamWrong;
    let tagWrong = false;
    const tagTextProblems = new Set<string>();
    if (!page.tags || mapped.some((item) => !item.run.markedId))
      tagsMissing = true;
    else {
      const tagIds = page.tags.map((tag) => tag.id);
      if (
        new Set(tagIds).size !== tagIds.length ||
        mapped.some((item) => !tagIds.includes(item.run.markedId!))
      )
        tagsMissing = true;
      else {
        const tagged = tagIds.flatMap((id) =>
          mapped.filter((item) => item.run.markedId === id),
        );
        for (const unit of expected) {
          const text = tagged
            .filter((item) => item.unit === unit)
            .map((item) => textKey(item.run.text))
            .join("");
          if (text !== textKey(unit.text)) tagTextProblems.add(unit.id);
        }
        tagWrong =
          tagTextProblems.size > 0 ||
          collapsed(tagged.map((item) => item.unit.id)).join(",") !==
            expectedIds.join(",");
        tagsFailed ||= tagWrong;
      }
    }
    if (streamWrong || tagWrong) {
      const actualIds = streamWrong
        ? streamIds
        : collapsed(
            page.tags!.flatMap((tag) =>
              mapped
                .filter((item) => item.run.markedId === tag.id)
                .map((item) => item.unit.id),
            ),
          );
      const index =
        !streamWrong && tagTextProblems.size > 0
          ? expectedIds.findIndex((id) => tagTextProblems.has(id))
          : Array.from({
              length: Math.max(expectedIds.length, actualIds.length),
            }).findIndex(
              (_, offset) => actualIds[offset] !== expectedIds[offset],
            );
      for (const unit of expected.filter(
        (unit) =>
          unit.id === expectedIds[index] ||
          unit.id === actualIds[index] ||
          unit.id === actualIds[Math.max(0, index - 1)],
      )) {
        const separator = unit.entry.indexOf(":");
        evidence.push({
          section: unit.section || "export",
          ...(separator >= 0
            ? { entryId: unit.entry.slice(separator + 1) }
            : {}),
          field: unit.field ?? "export",
          page: page.page,
          excerpt: `${streamWrong ? "PDF extraction" : "PDF tags"} changes this passage's expected entry/column sequence: ${truncateReportExcerpt(unit.text, 500)}`,
        });
      }
    }
  }
  if (!count)
    return unknown(
      `Entry and column reading order was not assessed: ${incompleteReason ?? "no supported text regions were aligned."}`,
    );
  // Both channels must be supported before a pass can affect the score. A proven
  // extraction failure remains evidence even when the optional tags are absent.
  const failed = extractionFailed || tagsFailed;
  return {
    rating: failed ? 0 : incompleteReason || tagsMissing ? null : 5,
    reason: `${count} rendered paragraphs, bullets and entry headings aligned by text and page geometry. Extraction order: ${extractionFailed ? "out of sequence" : incompleteReason ? "not fully assessed" : "verified"}. Tagged logical order: ${tagsFailed ? "out of sequence" : incompleteReason ? "not fully assessed (incomplete page measurements)" : tagsMissing ? "not fully assessed (missing or incomplete tags)" : "verified"}. ${failed ? "An entry or column sequence differs from the renderer's intended order." : incompleteReason ? "This criterion is excluded from the score because page measurements are incomplete." : tagsMissing ? "This criterion is excluded from the score because tagged order is incomplete." : "Both preserve the renderer's intended page, column and entry sequence."}${incompleteReason ? ` ${incompleteReason}` : ""} Dates and other decorative metadata are outside this measurement.`,
    evidence: evidence.slice(0, 30),
  };
}
