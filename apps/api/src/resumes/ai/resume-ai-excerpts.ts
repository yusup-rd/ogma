import type { DraftContent } from "../../../../../packages/contracts/resume-content";
import {
  reportTextAnchors,
  truncateReportExcerpt,
} from "../resume-report-content";
import {
  reviewParagraphs,
  splitReviewParagraph,
  reviewPartEdges,
} from "./resume-review-text";

export const reportExcerpts = (content: DraftContent) =>
  reportTextAnchors(content, reviewParagraphs)
    .flatMap((anchor) => {
      const parts = splitReviewParagraph(anchor.excerpt);
      const edges = reviewPartEdges(anchor.excerpt, parts);
      return parts.map((excerpt, index) => ({
        ...anchor,
        ...edges[index],
        excerpt,
        label:
          parts.length > 1
            ? `${truncateReportExcerpt(anchor.label ?? "Resume text", 130)} · Part ${index + 1} of ${parts.length}`
            : anchor.label,
      }));
    })
    .map((anchor, index) => ({ ...anchor, id: `excerpt-${index + 1}` }));
