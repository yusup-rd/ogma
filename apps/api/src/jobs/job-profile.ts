import {
  libraryEntryContentSchema,
  librarySections,
  type LibraryKind,
  libraryValue,
} from "@ogma/contracts/content-library";
import type { ResumeDocument } from "@ogma/contracts/resume-workspace";
import type { Prisma } from "../generated2/database-client/client";
import { blankDocument } from "../resumes/resumes.service";
import { checkTailoring, evidence } from "./job-evidence";
import { entryKey, sectionKey } from "@ogma/contracts/resolve-resume";
import { BadRequestException } from "@nestjs/common";

// Rank eligible metadata before fetching any revision payloads. The same
// bounded list lets record recheck freshness without decoding the CV again.
export async function profileRows(
  db: Prisma.TransactionClient,
  ownerId: string,
  base?: ResumeDocument,
) {
  const document = base ?? blankDocument;
  const { content } = document;
  const sources = document.librarySources ?? [];
  if (sources.length >= 453) return [];
  const linked = new Set(
    [...sources, ...(document.experienceSources ?? [])].map(
      (item) => item.libraryId,
    ),
  );
  const capacity: Partial<Record<LibraryKind, number>> = {};
  for (const kind of Object.keys(librarySections) as LibraryKind[]) {
    if (kind === "personal" || kind === "links") capacity[kind] = base ? 0 : 1;
    else if (kind === "summary") capacity[kind] = content.summary ? 0 : 1;
    else {
      const entries = content[kind] ?? [];
      capacity[kind] = 50 - entries.length;
      for (const entry of entries) linked.add(entry.id);
    }
  }
  return db.$queryRaw<
    {
      id: string;
      currentRevision: number;
      createdAt: Date;
      fingerprint: string | null;
    }[]
  >`
    WITH eligible AS (
      SELECT id, current_revision, created_at, updated_at, kind,
        row_number() OVER (PARTITION BY kind ORDER BY updated_at DESC, id) AS rank
      FROM library_entries
      WHERE owner_id = ${ownerId}::uuid AND archived_at IS NULL
        AND NOT (id::text = ANY(${[...linked]}::text[]))
    ), selected AS (
      SELECT id, current_revision, created_at, updated_at FROM eligible
      WHERE rank <= (${JSON.stringify(capacity)}::jsonb ->> kind)::int
      ORDER BY updated_at DESC, id LIMIT ${453 - sources.length}
    )
    SELECT selected.id, current_revision AS "currentRevision",
      selected.created_at AS "createdAt",
      encode(sha256(convert_to(revision.content::text, 'UTF8')), 'hex') AS fingerprint
    FROM selected LEFT JOIN library_entry_revisions AS revision
      ON revision.entry_id = selected.id AND revision.revision = current_revision
    ORDER BY selected.updated_at DESC, selected.id
  `;
}

// Assemble a private, unsaved starting point. Existing pinned entries, local
// overrides, visibility settings and the source document are never updated.
export async function jobProfile(
  db: Prisma.TransactionClient,
  rows: Awaited<ReturnType<typeof profileRows>>,
  base?: ResumeDocument,
) {
  const document = structuredClone(base ?? blankDocument);
  const { content } = document;
  const sources = (document.librarySources ??= []);
  const revisions = rows.length
    ? await db.libraryEntryRevision.findMany({
        where: {
          OR: rows.map((r) => ({ entryId: r.id, revision: r.currentRevision })),
        },
        select: { entryId: true, content: true },
      })
    : [];
  const byId = new Map(revisions.map((r) => [r.entryId, r.content]));
  for (const row of rows) {
    const raw = libraryEntryContentSchema.parse(byId.get(row.id));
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
  const approved = [
    cv.resolved.content.summary,
    ...entries.filter((e) => indexes.has(e.index)).flatMap((e) => e.lines),
  ].join("\n");
  checkTailoring(approved, summary, true);
  const hidden = cv.document.hidden.filter((k) => k !== sectionKey("summary"));
  for (const { index, id } of entries)
    if (!indexes.has(index)) hidden.push(entryKey(id));
  return evidence({
    ...cv.document,
    hidden,
    content: { ...cv.document.content, summary, targetTitle: role },
  });
}
