import type { AnalysisExcerpt } from "@ogma/contracts/resume-report";
import { reviewUnits } from "./resume-review-text";

export const semanticRules = [
  "supporting-detail",
  "ownership",
  "clarity",
] as const;
export type SemanticRule = (typeof semanticRules)[number];

// A profile, academic honor or publication is not a work accomplishment.
// Eligibility is enforced in code, even if a provider ignores the prompt.
export const semanticRulesFor = (section: string): readonly SemanticRule[] =>
  ["experience", "projects", "volunteering"].includes(section)
    ? semanticRules
    : ["clarity"];

export function quotesCompleteThought(quote: string, excerpt: AnalysisExcerpt) {
  const normalize = (text: string) =>
    text
      .replace(/\s+/gu, " ")
      .trim()
      .replace(/^(?:[•●▪*-]|\d+[.)])\s+/u, "");
  const target = normalize(quote);
  const units = reviewUnits(excerpt.excerpt);
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  return units.some((unit, index) => {
    if (unit.contextOnly) return false;
    const text = normalize(unit.text);
    const partialStart = index === 0 && excerpt.partialStart;
    const partialEnd = index === units.length - 1 && excerpt.partialEnd;
    const sentences = Array.from(segmenter.segment(text), ({ segment }) =>
      normalize(segment),
    );
    return (
      (unit.bullet && text === target && !partialStart && !partialEnd) ||
      sentences.some(
        (sentence, index) =>
          sentence === target &&
          !(partialStart && index === 0) &&
          !(partialEnd && index === sentences.length - 1),
      )
    );
  });
}
// Whitespace changes are presentation differences, never permission to change
// words or punctuation. Evidence always comes back from the original text.
export function sourceReviewQuote(
  source: string,
  quote: string,
): string | null {
  const trimmed = quote.trim();
  if (!trimmed) return null;
  if (source.includes(trimmed)) return trimmed;
  let normalized = "";
  const offsets: number[] = [];
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (/\s/u.test(char)) {
      if (!normalized.endsWith(" ")) {
        normalized += " ";
        offsets.push(index);
      }
    } else {
      normalized += char;
      offsets.push(index);
    }
  }
  const target = trimmed.replace(/\s+/gu, " ");
  const at = normalized.indexOf(target);
  return at < 0
    ? null
    : source.slice(offsets[at], offsets[at + target.length - 1] + 1);
}
