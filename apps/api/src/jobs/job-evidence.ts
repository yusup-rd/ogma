import { resumeDocumentSchema } from "@ogma/contracts/resume-workspace";
import { resolveResume } from "@ogma/contracts/resolve-resume";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { layoutDraftSchema } from "../resume-layouts/layout-draft";
import { getResumeLayout } from "../resume-layouts/layout-catalog";
import { reportContentForDraft } from "../resumes/resume-report-content";
import { reportExcerpts } from "../resumes/ai/resume-ai-excerpts";
import {
  applyRewrite,
  preservesRewriteNumbers,
  rewriteIndex,
  rewriteTarget,
  validateRewriteVocabulary,
} from "../resumes/ai/resume-rewrite-target";
import { formatResumeCounts } from "../resumes/ai/resume-metric-style";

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
  const index = rewriteIndex();
  const targetFor = (
    draft: typeof document,
    anchor: (typeof passages)[number],
  ) => rewriteTarget(draft, anchor, undefined, index);
  const collect = () =>
    passages.flatMap((anchor) => {
      const units = anchor.excerpt.startsWith("• ")
        ? [anchor.excerpt]
        : index.sentences(anchor.excerpt).map((s) => s.trim());
      return units.flatMap((excerpt) => {
        try {
          const target = targetFor(document, { ...anchor, excerpt });
          return [{ ...anchor, excerpt: target.before }];
        } catch {
          return [];
        }
      });
    });
  const { targetTitle, skills, certifications, languages, awards } = content;
  let cached: ReturnType<typeof collect> | undefined;
  for (const e of content.experience)
    add(
      e.id,
      [
        e.position,
        e.employer,
        e.location,
        e.employmentType,
        e.startDate,
        e.endDate,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  for (const e of content.education)
    add(
      e.id,
      [
        e.university,
        e.location,
        e.degree,
        e.fieldOfStudy,
        e.gpa,
        e.startDate,
        e.endDate,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  for (const e of content.projects)
    add(
      e.id,
      [e.name, e.organization, e.startDate, e.endDate]
        .filter(Boolean)
        .join(" · "),
    );
  for (const e of content.volunteering)
    add(
      e.id,
      [e.organization, e.involvement, e.city, e.state, e.startDate, e.endDate]
        .filter(Boolean)
        .join(" · "),
    );
  for (const e of content.publications)
    add(e.id, [e.name, e.publisher, e.date].filter(Boolean).join(" · "));
  if (targetTitle) add(undefined, "Target role · " + targetTitle);
  for (const group of skills)
    add(
      group.id,
      [
        group.category,
        ...group.skills.map((s) =>
          s.level ? `${s.name} (${s.level})` : s.name,
        ),
      ]
        .filter(Boolean)
        .join(" · "),
    );
  for (const c of certifications)
    add(
      c.id,
      [
        c.name,
        c.provider,
        c.startDate && "Issued " + c.startDate,
        c.endDate && "Expires " + c.endDate,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  for (const l of languages ?? [])
    add(l.id, [l.name, l.level].filter(Boolean).join(" · "));
  for (const a of awards)
    add(a.id, [a.name, a.organization, a.date].filter(Boolean).join(" · "));
  return {
    document,
    resolved,
    layout,
    editable: () => (cached ??= collect()),
    targetFor,
    records,
    lines: records.map((r) => r.text),
  };
}

export function checkTailoring(
  evidence: string,
  after: string,
  summary = false,
) {
  const source = formatResumeCounts(evidence);
  const proposal = formatResumeCounts(after);
  try {
    // Summaries may omit source metrics. A replacement must retain them.
    if (
      !proposal.trim() ||
      !preservesRewriteNumbers(
        summary ? "" : source,
        summary ? source : "",
        proposal,
      )
    )
      throw new Error();
    validateRewriteVocabulary(
      source,
      summary ? "skills include experience" : "",
      proposal,
      summary ? "summary" : "passage",
    );
  } catch {
    throw new BadRequestException(
      "Review the draft against the selected evidence.",
    );
  }
}

export function tailored(
  base: ReturnType<typeof evidence>,
  changes: { index: number; after: string }[],
) {
  const excerpts = base.editable();
  let next = base.document;
  const seen = new Set<number>();
  for (const { index, after } of changes) {
    const anchor = excerpts[index];
    if (!anchor || seen.has(index) || !after.trim())
      throw new ConflictException("Review the selected changes.");
    seen.add(index);
    checkTailoring(anchor.excerpt, after);
    try {
      const target = base.targetFor(next, anchor);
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
