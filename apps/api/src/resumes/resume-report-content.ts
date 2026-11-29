import type { AnalysisExcerpt } from "@ogma/contracts/resume-report";
import type {
  DraftContent,
  RichBlock,
  RichText,
} from "../../../../packages/contracts/resume-content";
import { designDefaults } from "../resume-layouts/design-options";
import type { LayoutDraft } from "../resume-layouts/layout-draft";
import type { ResumeLayout } from "../resume-layouts/layout-catalog";
import {
  reviewParagraphs,
  splitReviewParagraph,
  reviewPartEdges,
} from "./resume-review-text";

export const reportContentForDraft = (
  draft: LayoutDraft,
  layout: ResumeLayout,
): DraftContent => ({
  ...draft.content,
  experience: draft.content.experience.map((entry) => ({
    ...entry,
    projects:
      (draft.style.workProjectTables ??
      designDefaults(layout).workProjectTables)
        ? entry.projects
        : [],
  })),
});

const paragraphs = (blocks: RichBlock[]): string[] =>
  blocks.flatMap((block) =>
    block.type === "paragraph"
      ? [
          (block.content ?? [])
            .map((inline) => (inline.type === "text" ? inline.text : " "))
            .join(""),
        ]
      : block.content.flatMap((item) => paragraphs(item.content)),
  );
export const reportParagraphs = (text: RichText) =>
  paragraphs(text.content ?? [])
    .map((value) => value.trim())
    .filter(Boolean);

// Build field anchors without contact fields or photos. AI selections are
// prepared separately below; deterministic checks keep the original paragraphs.
function textAnchors(
  content: DraftContent,
  getParagraphs: (text: RichText) => string[],
): AnalysisExcerpt[] {
  const excerpts: AnalysisExcerpt[] = [];
  const add = (
    section: string,
    entryId: string | undefined,
    field: string,
    text: string,
    label: string,
  ) => {
    const excerpt = text.trim();
    if (!excerpt) return;
    excerpts.push({
      id: `excerpt-${excerpts.length + 1}`,
      section,
      entryId,
      field,
      excerpt,
      label: truncateReportExcerpt(label, 160),
    });
  };
  add("summary", undefined, "summary", content.summary, "Summary");
  for (const section of [
    "experience",
    "projects",
    "volunteering",
    "education",
    "publications",
  ] as const) {
    for (const entry of content[section]) {
      const sectionLabel = section[0].toUpperCase() + section.slice(1);
      const title =
        "position" in entry
          ? [entry.position, entry.employer].filter(Boolean).join(" at ")
          : "degree" in entry
            ? [entry.degree, entry.university].filter(Boolean).join(" at ")
            : "involvement" in entry
              ? [entry.involvement, entry.organization]
                  .filter(Boolean)
                  .join(" at ")
              : entry.name;
      const label = title ? `${sectionLabel} — ${title}` : sectionLabel;
      for (const text of getParagraphs(entry.description))
        add(section, entry.id, "description", text, label);
      if ("projects" in entry)
        for (const project of entry.projects ?? [])
          for (const text of getParagraphs(project.description))
            add(
              section,
              entry.id,
              `project:${project.id}`,
              text,
              `${label} · ${project.name}`,
            );
    }
  }
  return excerpts;
}

export const reportTextAnchors = (content: DraftContent) =>
  textAnchors(content, reportParagraphs);

export const reportExcerpts = (content: DraftContent) =>
  textAnchors(content, reviewParagraphs)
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

export function truncateReportExcerpt(value: string, limit = 600) {
  const excerpt = value.slice(0, limit);
  const last = excerpt.charCodeAt(excerpt.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? excerpt.slice(0, -1) : excerpt;
}
