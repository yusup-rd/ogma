import type { DraftContent } from "../../../../../packages/contracts/resume-content";
import { reportTextAnchors } from "../resume-report-content";
import { reviewParagraphs, reviewUnits } from "./resume-review-text";

export const reportExcerpts = (content: DraftContent) =>
  reportTextAnchors(content, reviewParagraphs)
    .flatMap((anchor) => {
      const units = reviewUnits(anchor.excerpt).filter(
        (unit) => !unit.contextOnly,
      );
      return units.map((unit, index) => ({
        ...anchor,
        excerpt: unit.text.replace(/\s+/gu, " ").trim(),
        context: index === 0 ? anchor.excerpt : undefined,
        contextId: `${anchor.section}:${anchor.entryId ?? "profile"}:${anchor.field}`,
        entryLabel: anchor.label,
        unitLabel: `${unit.bullet ? "Bullet" : "Passage"} ${index + 1} of ${units.length}`,
      }));
    })
    .map((anchor, index) => ({ ...anchor, id: `excerpt-${index + 1}` }));
