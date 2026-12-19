import {
  libraryValue,
  librarySections,
  type LibraryValue,
  type LibraryEntryContent,
  type LibraryKind,
} from "@ogma/contracts/content-library";
import type { RichText } from "../../../../../packages/contracts/resume-content";
export {
  libraryValue,
  type LibraryValue,
  type LinkFields,
  type PersonalFields,
} from "@ogma/contracts/content-library";
export const linkFields = ["linkedin", "github", "website"] as const;
export function libraryContent(draft: LibraryValue): LibraryEntryContent {
  const { kind, value } = draft;
  const fields = Object.fromEntries(
    Object.keys(librarySections[kind].fields).flatMap((key) => {
      const field = Object.entries(value).find(([name]) => name === key)?.[1];
      return typeof field === "string" ? [[key, field]] : [];
    }),
  );
  switch (kind) {
    case "personal":
      return { kind, fields, photo: value.photo, photoCrop: value.photoCrop };
    case "links": {
      const merged = { ...draft.originalFields, ...fields };
      const original = draft.originalFields;
      if (
        original?.url &&
        draft.legacyUrlField &&
        value[draft.legacyUrlField] !== original.url
      )
        delete merged.url;
      return { kind, fields: merged };
    }
    case "summary":
      return { kind, fields, summary: value.summary };
    case "experience":
      return {
        kind,
        fields,
        description: value.description,
        logo: value.logo,
        current: value.current,
        projects: value.projects?.filter(
          ({ name, description }) =>
            name.trim() || richTextLines(description).length,
        ),
      };
    case "skills":
      if (
        draft.legacySingle &&
        !value.category.trim() &&
        value.skills.length === 1
      )
        return {
          kind,
          fields: {
            name: value.skills[0].name.trim(),
            level: value.skills[0].level,
          },
        };
      return {
        kind,
        fields,
        skills: value.skills
          .map((skill) => ({ ...skill, name: skill.name.trim() }))
          .filter(({ name }) => name),
      };
    case "education":
    case "projects":
    case "volunteering":
    case "publications":
      return { kind, fields, description: value.description };
    default:
      return { kind, fields };
  }
}

export function richTextLines(value: RichText): string[] {
  return (value.content ?? []).flatMap((block): string[] =>
    block.type === "paragraph"
      ? (block.content ?? [])
          .map((node) => (node.type === "hardBreak" ? "\n" : node.text))
          .join("")
          .trim()
          .split("\n")
          .filter(Boolean)
      : block.content.flatMap((item) =>
          richTextLines({ type: "doc", content: item.content }),
        ),
  );
}

export function libraryTitle(content: LibraryEntryContent) {
  const { kind, fields } = content;
  switch (kind) {
    case "personal":
      return (
        [fields.firstName, fields.lastName].filter(Boolean).join(" ") ||
        librarySections[kind].label
      );
    case "summary":
      return librarySections[kind].label;
    case "experience":
      return fields.position || fields.employer;
    case "education":
      return fields.university || fields.degree;
    case "skills":
      return fields.category || fields.name;
    case "links":
      return fields.name || librarySections[kind].label;
    case "volunteering":
      return fields.involvement || fields.organization;
    default:
      return fields.name;
  }
}

export function librarySubtitle(content: LibraryEntryContent) {
  const { kind, fields } = content;
  if (kind === "experience") {
    return [
      fields.position && fields.employer,
      [fields.startDate, content.current ? "Present" : fields.endDate]
        .filter(Boolean)
        .join(" – "),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (kind === "skills" && content.skills)
    return content.skills.map(({ name }) => name).join(", ");
  if (kind === "education") return fields.degree;
  if (kind === "links")
    return [
      fields.linkedin && "LinkedIn",
      fields.github && "GitHub",
      fields.website && "Website",
      fields.url,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    fields.organization || fields.provider || fields.level || fields.publisher
  );
}

export function blankLibraryValue(kind: LibraryKind, id: string) {
  return libraryValue(id, { kind, fields: {} });
}
