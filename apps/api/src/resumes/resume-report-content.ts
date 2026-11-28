import type { AnalysisExcerpt } from "@ogma/contracts/resume-report";
import type {
  DraftContent,
  RichBlock,
  RichText,
} from "../../../../packages/contracts/resume-content";
import { designDefaults } from "../resume-layouts/design-options";
import type { LayoutDraft } from "../resume-layouts/layout-draft";
import type { ResumeLayout } from "../resume-layouts/layout-catalog";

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

// Bounded, explicit excerpts are also the complete AI consent payload. No contact fields or photos.
export function reportTextAnchors(content: DraftContent): AnalysisExcerpt[] {
  const excerpts: AnalysisExcerpt[] = [];
  const add = (
    section: string,
    entryId: string | undefined,
    field: string,
    text: string,
  ) => {
    const excerpt = text.trim();
    if (!excerpt) return;
    excerpts.push({
      id: `excerpt-${excerpts.length + 1}`,
      section,
      entryId,
      field,
      excerpt,
    });
  };
  add("summary", undefined, "summary", content.summary);
  for (const section of [
    "experience",
    "projects",
    "volunteering",
    "education",
    "publications",
  ] as const) {
    for (const entry of content[section]) {
      for (const text of reportParagraphs(entry.description))
        add(section, entry.id, "description", text);
      if ("projects" in entry)
        for (const project of entry.projects ?? [])
          for (const text of reportParagraphs(project.description))
            add(section, entry.id, `project:${project.id}`, text);
    }
  }
  return excerpts;
}

export const reportExcerpts = (content: DraftContent) =>
  reportTextAnchors(content)
    .slice(0, 20)
    .map((anchor) => ({
      ...anchor,
      excerpt: truncateReportExcerpt(anchor.excerpt),
    }));

export function truncateReportExcerpt(value: string, limit = 600) {
  const excerpt = value.slice(0, limit);
  const last = excerpt.charCodeAt(excerpt.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? excerpt.slice(0, -1) : excerpt;
}
