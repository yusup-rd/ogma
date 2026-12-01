import { designDefaults } from "../resume-layouts/design-options";
import {
  resumeColumns,
  type ResumeLayout,
} from "../resume-layouts/layout-catalog";
import type { LayoutDraft } from "../resume-layouts/layout-draft";
import {
  resumeEntries,
  resumeHeader,
  resumeSkills,
  sectionName,
} from "../resume-layouts/resume-content";
import {
  contactHref,
  contactLabel,
  linkedTextParts,
} from "../resume-layouts/resume-links";
import type {
  RichBlock,
  RichText,
} from "../../../../packages/contracts/resume-content";
import type { ExportInspection } from "./resume-report-rules";

// Word uses a linear export model. Compare its intended field text, not browser geometry or column headings.
export function wordReportInputs(
  draft: LayoutDraft,
  layout: ResumeLayout,
): ExportInspection {
  const { content, style } = draft;
  const defaults = designDefaults(layout);
  const header = resumeHeader(content, layout);
  const text: string[] = [header.name, header.pronouns];
  if (layout.id !== "essential") text.push(header.title);
  const links: ExportInspection["links"] = [];
  const add = (value: string | undefined) => {
    if (!value) return;
    const parts = linkedTextParts(value);
    text.push(parts.map((part) => part.text).join(""));
    for (const part of parts)
      if (part.href) links.push({ url: part.href, label: part.text });
  };
  const addRich = (rich: RichText) => {
    const visit = (blocks: RichBlock[]) => {
      for (const block of blocks) {
        if (block.type !== "paragraph") {
          for (const item of block.content) visit(item.content);
          continue;
        }
        let paragraph = "";
        for (const node of block.content ?? []) {
          if (node.type !== "text") {
            paragraph += "\n";
            continue;
          }
          const parts = linkedTextParts(node.text);
          paragraph += parts.map((part) => part.text).join("");
          for (const part of parts)
            if (part.href) links.push({ url: part.href, label: part.text });
        }
        text.push(paragraph);
      }
    };
    visit(rich.content ?? []);
  };
  for (const detail of header.details) {
    const label = contactLabel(detail.kind, detail.value);
    text.push(label);
    const href = contactHref(detail.kind, detail.value);
    if (href) links.push({ url: href, label });
  }
  const { main, side } = resumeColumns(
    layout,
    draft.sectionOrder,
    Boolean(content.languages?.some((language) => language.name.trim())),
  );
  const headings: string[] = [];
  for (const section of [...main, ...side]) {
    const dateFormat =
      section === "experience" && defaults.workExperience
        ? (style.workDateFormat ??
          style.dateFormat ??
          defaults.workExperience.dateFormat)
        : (style.dateFormat ?? defaults.dateFormat);
    const separator =
      section === "experience" && defaults.workExperience
        ? (style.workDateSeparator ??
          style.dateSeparator ??
          defaults.workExperience.dateSeparator)
        : (style.dateSeparator ?? defaults.dateSeparator);
    const entries =
      section === "summary"
        ? []
        : section === "skills"
          ? resumeSkills(content, style.groupSkills ?? defaults.groupSkills)
          : resumeEntries(
              content,
              section,
              dateFormat,
              style.workProjectTables ?? defaults.workProjectTables,
              separator,
            );
    const summaryTitle =
      layout.id === "essential" && section === "summary"
        ? header.title.trim()
        : "";
    if (
      section === "summary"
        ? content.summary.trim() || summaryTitle
        : entries.length
    ) {
      const heading =
        style.sectionOverrides?.[section]?.title ||
        summaryTitle ||
        sectionName(section, layout);
      headings.push(heading);
      text.push(heading);
    }
    if (section === "summary") {
      add(content.summary);
      continue;
    }
    for (const entry of entries) {
      for (const value of [
        entry.title,
        entry.subtitle,
        entry.gpa,
        entry.location,
        entry.employmentType,
        entry.date,
        ...(entry.metadata ?? []),
      ])
        add(value);
      if (entry.description) addRich(entry.description);
      for (const skill of entry.skills ?? []) add(skill.name);
      for (const project of entry.workProjects ?? []) {
        add(project.name);
        addRich(project.description);
      }
    }
  }
  return {
    text: text.join("\n"),
    headings,
    links,
    pageCount: 0,
    overflow: false,
    detachedHeadings: false,
    smallText: false,
  };
}
