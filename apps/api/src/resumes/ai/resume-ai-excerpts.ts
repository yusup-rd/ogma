import type { DraftContent } from "../../../../../packages/contracts/resume-content";
import { reportTextAnchors } from "../resume-report-content";
import { reviewParagraphs, reviewUnits } from "./resume-review-text";

export const reportExcerpts = (content: DraftContent) =>
  reportTextAnchors(content, reviewParagraphs)
    .flatMap((anchor) => {
      const units = reviewUnits(anchor.excerpt).filter(
        (unit) => !unit.contextOnly,
      );
      const bounded = units.flatMap<
        ReturnType<typeof reviewUnits>[number] & {
          partialStart?: boolean;
          partialEnd?: boolean;
        }
      >((unit) => {
        if (unit.text.length <= 32000) return [unit];
        const parts = [];
        for (let start = 0; start < unit.text.length;) {
          let end = Math.min(start + 32000, unit.text.length);
          if (
            end < unit.text.length &&
            /[\uD800-\uDBFF]/u.test(unit.text[end - 1])
          )
            end--;
          parts.push({
            ...unit,
            text: unit.text.slice(start, end),
            partialStart: start > 0,
            partialEnd: end < unit.text.length,
          });
          start = end;
        }
        return parts;
      });
      return bounded.map((unit, index) => ({
        ...anchor,
        ...("partialStart" in unit
          ? { partialStart: unit.partialStart, partialEnd: unit.partialEnd }
          : {}),
        excerpt: unit.text.replace(/\s+/gu, " ").trim(),
        context: index === 0 ? anchor.excerpt : undefined,
        contextId: `${anchor.section}:${anchor.entryId ?? "profile"}:${anchor.field}`,
        entryLabel: anchor.label,
        unitLabel: `${unit.bullet ? "Bullet" : "Passage"} ${index + 1} of ${bounded.length}`,
      }));
    })
    .map((anchor, index) => ({ ...anchor, id: `excerpt-${index + 1}` }));
