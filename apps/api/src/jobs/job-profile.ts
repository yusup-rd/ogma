import {
  libraryEntryContentSchema,
  libraryValue,
} from "@ogma/contracts/content-library";
import type { ResumeDocument } from "@ogma/contracts/resume-workspace";
import type { Prisma } from "../generated/database-client/client";
import { blankDocument } from "../resumes/resumes.service";
import { evidence } from "./job-evidence";
import { entryKey, sectionKey } from "@ogma/contracts/resolve-resume";
import { BadRequestException } from "@nestjs/common";

// Assemble a private, unsaved starting point. Existing pinned entries, local
// overrides, visibility settings and the source document are never updated.
export async function jobProfile(
  db: Prisma.TransactionClient,
  ownerId: string,
  base?: ResumeDocument,
) {
  const rows = await db.libraryEntry.findMany({
    where: { ownerId, archivedAt: null },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    include: { revisions: { orderBy: { revision: "desc" }, take: 1 } },
  });
  const document = structuredClone(base ?? blankDocument);
  const { content } = document;
  const sources = (document.librarySources ??= []);
  const linked = new Set(
    [...sources, ...(document.experienceSources ?? [])].map(
      (item) => item.libraryId,
    ),
  );
  for (const row of rows) {
    if (linked.has(row.id) || sources.length >= 453) continue;
    const raw = libraryEntryContentSchema.parse(row.revisions[0].content);
    const projected = libraryValue(row.id, raw);
    if (projected.kind === "personal") {
      if (base) continue;
      for (const key of [
        "firstName",
        "lastName",
        "email",
        "phone",
        "pronouns",
        "address",
      ] as const)
        content.contact[key] = projected.value[key];
    } else if (projected.kind === "links") {
      if (base) continue;
      Object.assign(content.contact, projected.value);
    } else if (projected.kind === "summary") {
      if (content.summary) continue;
      content.summary = projected.value.summary;
    } else {
      const entries: { id: string }[] = (content[projected.kind] ??= []);
      if (entries.length >= 50 || entries.some((e) => e.id === row.id))
        continue;
      entries.push(projected.value);
    }
    sources.push({
      entryId: row.id,
      libraryId: row.id,
      revision: row.currentRevision,
      content: raw,
    });
  }
  return evidence(document);
}

// Only offer visible source entries. A model selects numeric references;
// all work history, dates and skills are copied verbatim from the snapshot.
export function profileEntries(cv: ReturnType<typeof evidence>) {
  const grouped = new Map<
    string,
    { lines: string[]; seen: Set<string>; prefix: string }
  >();
  for (const { id, text, prefix } of cv.records) {
    if (!id) continue;
    // Keep the entry label once for consecutive bullets from the same
    // section. Project headings remain distinct within work experience.
    const group = grouped.get(id) ?? {
      lines: [] as string[],
      seen: new Set<string>(),
      prefix: "",
    };
    if (group.seen.has(text)) continue;
    group.seen.add(text);
    const line =
      prefix && prefix === group.prefix ? text.slice(prefix.length) : text;
    group.lines.push(line);
    group.prefix = prefix;
    grouped.set(id, group);
  }
  return Array.from(grouped, ([id, { lines }], index) => ({
    id,
    index,
    lines,
  }));
}
export function prepareProfile(
  cv: ReturnType<typeof evidence>,
  role: string,
  summary: string,
  selected: number[],
) {
  const entries = profileEntries(cv);
  const indexes = new Set(selected);
  if ((entries.length && !indexes.size) || selected.some((i) => !entries[i]))
    throw new BadRequestException();
  const hidden = cv.document.hidden.filter((k) => k !== sectionKey("summary"));
  for (const { index, id } of entries)
    if (!indexes.has(index)) hidden.push(entryKey(id));
  return evidence({
    ...cv.document,
    hidden,
    content: { ...cv.document.content, summary, targetTitle: role },
  });
}
