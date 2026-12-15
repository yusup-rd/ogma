import { resumeDocumentSchema } from "@ogma/contracts/resume-workspace";
import { resolveResume } from "@ogma/contracts/resolve-resume";
import { ConflictException } from "@nestjs/common";
import { layoutDraftSchema } from "../resume-layouts/layout-draft";
import { getResumeLayout } from "../resume-layouts/layout-catalog";
import { reportContentForDraft } from "../resumes/resume-report-content";
import { reportExcerpts } from "../resumes/ai/resume-ai-excerpts";
import {
  applyRewrite,
  rewriteTarget,
} from "../resumes/ai/resume-rewrite-target";

export function evidence(raw: unknown) {
  const document = resumeDocumentSchema.parse(raw);
  const layout = getResumeLayout(document.layoutId);
  if (!layout) throw new ConflictException("Choose another template.");
  const resolved = layoutDraftSchema.parse(resolveResume(document, layout));
  const content = reportContentForDraft(resolved, layout);
  const passages = reportExcerpts(content);
  const records = passages.map((e) => ({
    id: e.entryId,
    prefix: e.label + " — ",
    text: e.label + " — " + e.excerpt,
  }));
  const add = (id: string | undefined, text: string) => {
    if (text) records.push({ id, text, prefix: "" });
  };
  // Keep complete passages for matching, but offer only uniquely replaceable
  // sentences or bullets to the writer. Ambiguous repeats stay read-only.
  const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
  const editable = () =>
    passages.flatMap((anchor) => {
      const units = anchor.excerpt.startsWith("• ")
        ? [anchor.excerpt]
        : Array.from(sentences.segment(anchor.excerpt), (s) =>
            s.segment.trim(),
          );
      return units.flatMap((excerpt) => {
        try {
          const target = rewriteTarget(document, { ...anchor, excerpt });
          return [{ ...anchor, excerpt: target.before }];
        } catch {
          return [];
        }
      });
    });
  const { targetTitle, skills, certifications, languages, awards } = content;
  for (const section of [
    content.experience,
    content.education,
    content.projects,
    content.volunteering,
    content.publications,
  ]) {
    for (const entry of section)
      add(
        entry.id,
        Object.entries(entry)
          .filter(
            ([k, v]) =>
              typeof v === "string" && k !== "id" && !k.endsWith("Id") && v,
          )
          .map(([, v]) => v)
          .join(" · "),
      );
  }
  if (targetTitle) add(undefined, "Target role · " + targetTitle);
  for (const group of skills)
    add(
      group.id,
      [group.category, ...group.skills.map((s) => s.name)]
        .filter(Boolean)
        .join(" · "),
    );
  for (const c of certifications)
    add(c.id, [c.name, c.provider].filter(Boolean).join(" · "));
  for (const l of languages ?? [])
    add(l.id, [l.name, l.level].filter(Boolean).join(" · "));
  for (const a of awards)
    add(a.id, [a.name, a.organization, a.date].filter(Boolean).join(" · "));
  return {
    document,
    resolved,
    layout,
    editable,
    records,
    lines: records.map((r) => r.text),
  };
}

export function tailored(
  raw: unknown,
  changes: { index: number; after: string }[],
) {
  const base = evidence(raw);
  const excerpts = base.editable();
  let next = base.document;
  const seen = new Set<number>();
  for (const { index, after } of changes) {
    const anchor = excerpts[index];
    if (!anchor || seen.has(index) || !after.trim())
      throw new ConflictException("Review the selected changes.");
    seen.add(index);
    try {
      const target = rewriteTarget(next, anchor);
      if (target.before !== anchor.excerpt) throw new Error("Passage changed");
      next = applyRewrite(next, target, after.trim());
    } catch {
      throw new ConflictException(
        "This passage cannot be safely replaced. Choose another change.",
      );
    }
  }
  return evidence(next);
}
