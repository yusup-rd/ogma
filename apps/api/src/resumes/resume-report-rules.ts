import {
  criteria,
  diagnosticState,
  type AnalysisExcerpt,
  type EvidenceAnchor,
  type ReportDiagnostic,
} from "@ogma/contracts/resume-report";
import type { DraftContent } from "../../../../packages/contracts/resume-content";
import { contactHref } from "../resume-layouts/resume-links";
import type { PdfReadingPage, ReadingUnit } from "../imports/pdf-reading-data";
import { inspectReadingOrder } from "./resume-reading-order";
import {
  reportTextAnchors,
  truncateReportExcerpt,
} from "./resume-report-content";

export const normalizeReportText = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
export const coverageRating = (ratio: number) =>
  ratio >= 0.98
    ? 5
    : ratio >= 0.9
      ? 4
      : ratio >= 0.75
        ? 3
        : ratio >= 0.5
          ? 2
          : ratio > 0
            ? 1
            : 0;
export function diagnostic(
  id: string,
  rating: number | null,
  reason: string,
  action: string,
  evidence: EvidenceAnchor[] = [],
): ReportDiagnostic {
  const rule = criteria.find((criterion) => criterion.id === id);
  if (!rule) throw new Error("Unknown report rule");
  return {
    ...rule,
    rating,
    state: diagnosticState(rating),
    severity:
      rating !== null && rating <= 1
        ? "error"
        : rating !== null && rating < 5
          ? "warning"
          : "info",
    confidence: rating === null ? 0 : 1,
    reason,
    action,
    evidence: evidence.slice(0, 30),
    source: "measured",
  };
}
export function structureDiagnostics(
  content: DraftContent,
): ReportDiagnostic[] {
  const named = Boolean(
    content.contact.firstName.trim() || content.contact.lastName.trim(),
  );
  const reachable = Boolean(
    content.contact.email.trim() || content.contact.phone.trim(),
  );
  const evidence: EvidenceAnchor[] = [
    {
      section: "personal",
      field: "contact",
      excerpt: `${named ? "Name included" : "Name missing"}; ${reachable ? "contact method included" : "contact method missing"}.`,
    },
  ];
  const relevant = [
    content.experience,
    content.education,
    content.projects,
    content.skills,
    content.volunteering,
  ].filter((entries) => entries.length).length;
  const entries = [
    ...content.experience.map((entry) => ({
      section: "experience",
      entryId: entry.id,
      field: "position",
      excerpt: [entry.position, entry.employer].filter(Boolean).join(" · "),
      complete: Boolean(entry.position.trim() && entry.employer?.trim()),
    })),
    ...content.education.map((entry) => ({
      section: "education",
      entryId: entry.id,
      field: "university",
      excerpt: [entry.university, entry.degree, entry.fieldOfStudy]
        .filter(Boolean)
        .join(" · "),
      complete: Boolean(
        entry.university.trim() &&
        (entry.degree.trim() || entry.fieldOfStudy.trim()),
      ),
    })),
    ...content.projects.map((entry) => ({
      section: "projects",
      entryId: entry.id,
      field: "name",
      excerpt: entry.name,
      complete: Boolean(entry.name.trim()),
    })),
    ...content.volunteering.map((entry) => ({
      section: "volunteering",
      entryId: entry.id,
      field: "organization",
      excerpt: [entry.organization, entry.involvement]
        .filter(Boolean)
        .join(" · "),
      complete: Boolean(entry.organization.trim() && entry.involvement.trim()),
    })),
  ];
  const dated = (
    ["experience", "education", "projects", "certifications"] as const
  ).flatMap((section) =>
    content[section]
      .filter((entry) => entry.startDate && entry.endDate)
      .map((entry) => ({ ...entry, section })),
  );
  const reversed = dated.filter((entry) => {
    const length = Math.min(entry.startDate.length, entry.endDate.length);
    return entry.startDate.slice(0, length) > entry.endDate.slice(0, length);
  });
  const social = (["linkedin", "github"] as const).filter((key) =>
    content.contact[key].trim(),
  );
  const matching = social.filter((key) => {
    const href = contactHref(key, content.contact[key]);
    if (!href) return false;
    const host = new URL(href).hostname.toLowerCase();
    return host === `${key}.com` || host.endsWith(`.${key}.com`);
  });
  const excerpts = reportTextAnchors(content).filter(
    (anchor) =>
      !/^(?:tech|technology|technologies|tech\s*stack|stack|links?|tools|skills)\s*:/iu.test(
        anchor.excerpt.trim(),
      ),
  );
  const seen = new Set<string>();
  const duplicates = excerpts.filter(({ excerpt }) => {
    const key = excerpt
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
    const duplicate = seen.has(key);
    seen.add(key);
    return duplicate;
  });
  return [
    diagnostic(
      "identity",
      named && reachable ? 5 : named || reachable ? 2 : 0,
      `${named ? "A name is included" : "A name is missing"}; ${reachable ? "an email or phone is included" : "an email or phone is missing"}.`,
      "Include your name and at least one way to contact you in Personal details.",
      evidence,
    ),
    diagnostic(
      "sections",
      relevant ? 5 : content.summary.trim() ? 2 : 0,
      relevant
        ? `${relevant} relevant section types are included. No particular career path or section count is required.`
        : "Only a summary or no substantive sections are included.",
      "Include the experience, education, projects, volunteering or skills relevant to your background.",
    ),
    diagnostic(
      "entry-context",
      entries.length
        ? coverageRating(
            entries.filter((entry) => entry.complete).length / entries.length,
          )
        : null,
      entries.length
        ? `${entries.filter((entry) => entry.complete).length} of ${entries.length} entries identify the role and organization, school and qualification, or project name.`
        : "No applicable entries are included.",
      "Give each included entry enough context to identify your role, study or project.",
      entries
        .filter((entry) => !entry.complete)
        .map((entry) => ({
          ...entry,
          excerpt: truncateReportExcerpt(entry.excerpt),
        })),
    ),
    diagnostic(
      "dates",
      dated.length ? coverageRating(1 - reversed.length / dated.length) : null,
      dated.length
        ? `${reversed.length} of ${dated.length} complete date ranges end before they start. Career breaks and overlapping roles are not penalized.`
        : "No complete date ranges are available for comparison.",
      "Correct reversed dates; leave uncertain dates blank until you can confirm them.",
      reversed.map((entry) => ({
        section: entry.section,
        entryId: entry.id,
        field: "dates",
        excerpt: `${entry.startDate} – ${entry.endDate}`,
      })),
    ),
    diagnostic(
      "social-links",
      social.length ? coverageRating(matching.length / social.length) : null,
      social.length
        ? `${matching.length} of ${social.length} social links match their labeled service.`
        : "No social links are included; these are optional.",
      "Use the matching LinkedIn or GitHub field; put other sites in Website.",
      social
        .filter((key) => !matching.includes(key))
        .map((field) => ({
          section: "personal",
          field,
          excerpt: "The destination does not match this service.",
        })),
    ),
    diagnostic(
      "repetition",
      excerpts.length > 1
        ? coverageRating(1 - duplicates.length / excerpts.length)
        : null,
      excerpts.length > 1
        ? `${duplicates.length} repeated paragraphs among ${excerpts.length} included paragraphs. This checks exact repetitions, not semantic similarity.`
        : "At least two included excerpts are needed to check repetition.",
      "Use each bullet to describe a distinct contribution. Keep repeated wording only when it conveys necessary context.",
      duplicates.map((anchor) => ({
        ...anchor,
        excerpt: truncateReportExcerpt(anchor.excerpt),
      })),
    ),
  ];
}

// Three distinct passages is Ogma's editorial threshold for showing a tip.
const commonOpeners = new Set(
  "engineer engineered devise devised configure configured debug debugged deploy deployed refactor refactored validate validated verify verified write wrote establish established introduce introduced facilitate facilitated add added apply applied achieve analyze author automate build collaborate coordinate create deliver design develop drive execute implement improve increase integrate launch lead manage maintain optimize organize plan produce provide reduce refine resolve streamline support test train upgrade work achieved analyzed authored automated built collaborated coordinated created delivered designed developed drove executed implemented improved increased integrated launched led managed maintained optimized organized planned produced provided reduced refined resolved streamlined supported tested trained upgraded worked".split(
    " ",
  ),
);
const openingText = (excerpt: string) =>
  excerpt.replace(/^\s*(?:[\u2022\u25cf\u25aa*-]|\d+[.)])?\s*/u, "").trim();

export function recognizedOpeningVerb(excerpt: string) {
  const verb = openingText(excerpt)
    .match(/^[a-z]+\b/iu)?.[0]
    .toLowerCase();
  return verb && commonOpeners.has(verb) ? verb : null;
}
export function repeatedOpeningTips(
  excerpts: AnalysisExcerpt[],
): ReportDiagnostic[] {
  const groups = new Map<string, Map<string, EvidenceAnchor>>();
  for (const { section, field, entryId, excerpt } of excerpts) {
    if (!["experience", "projects", "volunteering"].includes(section)) continue;
    const passage = openingText(excerpt);
    const verb = recognizedOpeningVerb(excerpt);
    if (!verb) continue;
    const group = groups.get(verb) ?? new Map<string, EvidenceAnchor>();
    group.set(passage.toLowerCase(), {
      section,
      field,
      entryId,
      excerpt: truncateReportExcerpt(excerpt),
    });
    groups.set(verb, group);
  }
  return [...groups]
    .filter(([, group]) => group.size >= 3)
    .map(([verb, group]) => ({
      id: `opening-verb:${verb}`,
      category: "writing",
      label: `Repeated opening verb: ${verb}`,
      state: "advisory",
      source: "advisory",
      severity: "info",
      confidence: 1,
      rating: null,
      weight: 0,
      reason: `${group.size} distinct passages start with "${verb}".`,
      action:
        verb === "developed"
          ? 'Consider "designed" if you planned how it would work, "built" if you implemented it, or "maintained" if you kept it running. Keep "developed" wherever it fits best.'
          : "Look at what you did in each passage. Choose a more specific opening verb where it helps distinguish the work. Keep the original verb wherever it fits best.",
      evidence: [...group.values()].slice(0, 30),
    }));
}

export interface ExportInspection {
  readingUnits?: ReadingUnit[];
  text: string;
  headings: string[];
  overflow: boolean;
  detachedHeadings: boolean;
  smallText: boolean;
  pageCount: number;
  links: { url: string; label: string }[];
}
export interface ExtractedArtifact {
  readingPages?: PdfReadingPage[];
  text: string;
  pageCount: number | null;
  links: { url: string; label: string; page: number }[];
}
export function exportDiagnostics(
  content: DraftContent,
  inspection: ExportInspection,
  extracted: ExtractedArtifact,
  format: "pdf" | "docx",
): ReportDiagnostic[] {
  const reading = inspectReadingOrder(
    format === "pdf" ? inspection.readingUnits : [],
    format === "pdf" ? extracted.readingPages : [],
  );
  // Count token occurrences: one occurrence cannot stand in for arbitrarily many missing words.
  const tokens = (text: string) =>
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  const expected = tokens(inspection.text);
  const available = new Map<string, number>();
  for (const token of tokens(extracted.text))
    available.set(token, (available.get(token) ?? 0) + 1);
  const missing = expected.filter((token) => {
    const count = available.get(token) ?? 0;
    if (!count) return true;
    available.set(token, count - 1);
    return false;
  });
  const coverage = expected.length ? 1 - missing.length / expected.length : 0;
  const fields = [
    content.contact.firstName,
    content.contact.lastName,
    content.contact.phone,
  ].filter((value) => value.trim());
  const actualTokens = tokens(extracted.text);
  let preserved = fields.filter((value) => {
    const fieldTokens = tokens(value);
    return (
      fieldTokens.length > 0 &&
      actualTokens.some((_, index) =>
        fieldTokens.every(
          (token, offset) => actualTokens[index + offset] === token,
        ),
      )
    );
  }).length;
  if (content.contact.email.trim()) {
    fields.push(content.contact.email);
    const email = content.contact.email
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/@/g, "\\s*@\\s*")
      .replace(/\\\./g, "\\s*\\.\\s*");
    if (
      new RegExp(
        `(?<![\\p{L}\\p{N}._%+@-])${email}(?![\\p{L}\\p{N}._%+@-])`,
        "u",
      ).test(extracted.text.normalize("NFKC").toLowerCase())
    )
      preserved++;
  }
  const headings = inspection.headings.map(normalizeReportText).filter(Boolean);
  const lines = extracted.text.split(/\r?\n/).map(normalizeReportText);
  let cursor = 0;
  let ordered = 0;
  for (const heading of headings) {
    const position = lines.findIndex(
      (line, index) => index >= cursor && line === heading,
    );
    if (position >= 0) {
      ordered++;
      cursor = position + 1;
    }
  }
  const labelKey = (value: string) =>
    value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  const destinationKey = (value: string) => {
    try {
      return new URL(value).href;
    } catch {
      return value;
    }
  };
  const remainingLinks = [...extracted.links];
  const linkProblems: EvidenceAnchor[] = [];
  const unmatchedLinks = inspection.links.filter((link) => {
    const position = remainingLinks.findIndex(
      (target) =>
        labelKey(target.label) === labelKey(link.label) &&
        destinationKey(target.url) === destinationKey(link.url),
    );
    if (position >= 0) {
      remainingLinks.splice(position, 1);
      return false;
    }
    return true;
  });
  const linkMatches = inspection.links.length - unmatchedLinks.length;
  for (const link of unmatchedLinks) {
    {
      const destinations = remainingLinks.filter(
        (target) => destinationKey(target.url) === destinationKey(link.url),
      );
      const labels = remainingLinks.filter(
        (target) => labelKey(target.label) === labelKey(link.label),
      );
      const sameLabel = labels.length === 1 ? labels[0] : undefined;
      const sameDestination =
        destinations.length === 1 ? destinations[0] : undefined;
      const ambiguous =
        labels.length > 1 || (!sameLabel && destinations.length > 1);
      const observed = ambiguous ? undefined : (sameLabel ?? sameDestination);
      const problem = ambiguous
        ? "Several exported links match this text or destination, so this link could not be verified."
        : sameLabel
          ? `The exported link opens ${sameLabel.url} instead.`
          : sameDestination
            ? `The link is clickable, but its displayed text could not be verified. Detected text: “${sameDestination.label}”.`
            : "This clickable link was not found in the exported resume.";
      linkProblems.push({
        section: "export",
        field: "Affected link",
        excerpt: truncateReportExcerpt(
          `Link text: ${link.label}\nShould open: ${link.url}\n${problem}`,
        ),
        ...(format === "pdf" && observed ? { page: observed.page } : {}),
      });
      if (observed) remainingLinks.splice(remainingLinks.indexOf(observed), 1);
    }
  }
  const exportAnchor = (excerpt: string): EvidenceAnchor[] => [
    { section: "export", field: format, excerpt },
  ];
  return [
    diagnostic(
      "text-coverage",
      expected.length ? coverageRating(coverage) : null,
      expected.length
        ? `${expected.length - missing.length} of ${expected.length} expected word occurrences were extracted. Token matching does not prove exact line order.`
        : "The resolved document has no text to compare.",
      "Review missing text in the downloaded export. Check the affected content and font before changing templates.",
      exportAnchor(
        missing.length
          ? `Missing tokens: ${missing.slice(0, 20).join(", ")}`
          : "All expected word occurrences were extracted.",
      ),
    ),
    diagnostic(
      "field-coverage",
      fields.length ? coverageRating(preserved / fields.length) : null,
      `${preserved} of ${fields.length} included name and contact fields survived extraction. Missing optional contact fields are not penalized here.`,
      "Confirm included contact information is selectable text in the export.",
      exportAnchor(`${preserved}/${fields.length} included fields extracted.`),
    ),
    diagnostic(
      "reading-order",
      headings.length > 1 ? coverageRating(ordered / headings.length) : null,
      headings.length > 1
        ? `${ordered} of ${headings.length} section headings were found in sequence. Entry and column interleaving still needs visual review.`
        : "At least two section headings are needed to assess their order.",
      "Inspect the downloaded section order and try a different layout if extraction reorders it.",
      exportAnchor(`${ordered}/${headings.length} headings found in sequence.`),
    ),
    diagnostic(
      "entry-reading-order",
      reading.rating,
      reading.reason,
      "Check the affected entry and page in the downloaded resume. If its extracted text changes order, try another layout. Unsupported measurements do not affect your score.",
      reading.evidence,
    ),
    diagnostic(
      "links",
      inspection.links.length
        ? coverageRating(linkMatches / inspection.links.length)
        : null,
      inspection.links.length
        ? linkProblems.length
          ? `${linkProblems.length} of ${inspection.links.length} links could not be fully verified in your exported resume. See the affected links below. This checks clickable links, not whether your contact details are correct.`
          : `All ${linkMatches} links kept their displayed text and open the expected address.`
        : "No links are included; this check does not apply.",
      linkProblems.length
        ? "Download your resume and click each affected link. Check that it opens the website, email app, or phone app shown below. If it works and the text looks correct, your contact details need no changes; this may be an export-reading issue. If it opens the wrong address, correct that link in Content and run Resume Check again."
        : "Keep link text clear and check links after changing them.",
      linkProblems,
    ),
    diagnostic(
      "page-fit",
      format === "pdf"
        ? inspection.overflow
          ? 1
          : inspection.detachedHeadings
            ? 3
            : 5
        : null,
      format === "pdf"
        ? `${inspection.overflow ? "Text extends beyond a measured page boundary" : "Text fits measured page boundaries"}; ${inspection.detachedHeadings ? "a heading is detached from content" : "headings stay with content"}. Geometry is measured in the matching Chromium layout.`
        : "Word pagination depends on the Word renderer and installed fonts; browser geometry is excluded.",
      "Adjust spacing or margins, or add a section page break. Open the downloaded file to confirm its layout.",
      [
        {
          section: "design",
          field: "spacing",
          excerpt:
            format === "pdf"
              ? `${inspection.pageCount} measured pages.`
              : "Word geometry not assessed.",
        },
      ],
    ),
    diagnostic(
      "text-size",
      format === "pdf" ? (inspection.smallText ? 2 : 5) : null,
      format === "pdf"
        ? inspection.smallText
          ? "Some rendered text is smaller than 8 points."
          : "Measured text is at least 8 points."
        : "Word font rendering is not measured by the browser.",
      "Increase small text to a comfortable reading size and verify the downloaded file.",
      [
        {
          section: "design",
          field: "typography",
          excerpt:
            "8 points is the minimum legibility threshold in this rubric.",
        },
      ],
    ),
  ];
}
