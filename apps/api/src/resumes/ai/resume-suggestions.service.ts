import { recognizedOpeningVerb } from "../resume-report-rules";
import { reportExcerpts } from "./resume-ai-excerpts";
import { rewriteGuidance, rewriteReviewNote } from "./resume-rewrite-guidance";
import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  ServiceUnavailableException,
  type OnModuleDestroy,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import {
  resumeDocumentSchema,
  type ResumeDocument,
} from "@ogma/contracts/resume-workspace";
import {
  rewritePreviewSchema,
  rewriteSuggestionSchema,
} from "@ogma/contracts/resume-suggestions";
import { ResumesService } from "../resumes.service";
import { ResumeAnalysisService } from "../resume-analysis.service";
import { ResumeAnalysisAiService } from "./resume-analysis-ai.service";
import { ResumeCheckpointsService } from "../resume-checkpoints.service";
import { semanticRulesFor } from "./resume-semantic-policy";
import { reportContentForDraft } from "../resume-report-content";
import {
  compareReviewedPassage,
  rewriteTarget,
  applyRewrite,
  validateRewriteFacts,
  type RewriteTarget,
} from "./resume-rewrite-target";

interface PendingRewrite {
  question: string | null;
  fingerprint: string;
  id: string;
  ownerId: string;
  resumeId: string;
  revision: number;
  target: RewriteTarget;
  replacement: string;
  additionalEdits?: { target: RewriteTarget; replacement: string }[];
  expiresAt: number;
  cleanup: ReturnType<typeof setTimeout>;
}
@Injectable()
export class ResumeSuggestionsService implements OnModuleDestroy {
  private readonly pending = new Map<string, PendingRewrite>();
  private readonly generating = new Set<string>();
  private readonly applying = new Set<string>();
  constructor(
    private readonly resumes: ResumesService,
    private readonly analysis: ResumeAnalysisService,
    private readonly ai: ResumeAnalysisAiService,
    private readonly checkpoints: ResumeCheckpointsService,
  ) {}

  private removePending(id: string) {
    const pending = this.pending.get(id);
    if (pending) clearTimeout(pending.cleanup);
    this.pending.delete(id);
  }

  private remember(draft: Omit<PendingRewrite, "cleanup" | "expiresAt">) {
    const { id, ownerId, resumeId } = draft;
    for (const [key, pending] of this.pending)
      if (
        (pending.ownerId === ownerId && pending.resumeId === resumeId) ||
        pending.expiresAt <= Date.now()
      )
        this.removePending(key);
    const cleanup = setTimeout(() => this.removePending(id), 10 * 60_000);
    cleanup.unref();
    this.pending.set(id, {
      ...draft,
      expiresAt: Date.now() + 10 * 60_000,
      cleanup,
    });
  }

  onModuleDestroy() {
    for (const id of this.pending.keys()) this.removePending(id);
  }

  private async source(
    ownerId: string,
    resumeId: string,
    runId: string,
    checkId: string,
  ) {
    const report = await this.analysis.getRun(ownerId, resumeId, runId);
    const saved = await this.resumes.get(ownerId, resumeId);
    if (saved.locked)
      throw new ConflictException(
        "Unlock the resume before applying suggestions.",
      );
    if (
      report.draftRevision > saved.draftRevision ||
      report.status !== "complete"
    )
      throw new ConflictException(
        "Run Resume Check again before requesting a suggestion.",
      );
    const finding = report.checks.find(
      (check) =>
        check.id === checkId &&
        check.source === "ai" &&
        (check.state === "needs-attention" ||
          (check.state === "good" && check.rating === 4)),
    );
    const anchor = finding?.evidence[0];
    if (!finding || !anchor)
      throw new BadRequestException("Choose a current writing finding.");
    if (
      !semanticRulesFor(anchor.section).some(
        (rule) => rule === finding.id.split(":")[0],
      )
    )
      throw new BadRequestException(
        "This writing check no longer supports suggestions.",
      );
    const snapshot = await this.resumes.getRenderSnapshot(
      ownerId,
      resumeId,
      saved.draftRevision,
    );
    const entryParts = reportExcerpts(
      reportContentForDraft(snapshot.draft, snapshot.layout),
    );
    const newer = report.draftRevision < saved.draftRevision;
    const checkpoint = newer
      ? await this.checkpoints.firstDocumentSinceReview(
          ownerId,
          resumeId,
          report.draftRevision,
          saved.draftRevision,
        )
      : null;
    let bulletId: string | undefined;
    if (checkpoint) {
      const state = compareReviewedPassage(
        checkpoint.document,
        saved.document,
        anchor,
        checkpoint.revision !== report.draftRevision,
      );
      if (state.status === "changed") return { changed: state };
      bulletId = state.bulletId;
    }
    const candidates = entryParts.filter(
      (excerpt) =>
        excerpt.section === anchor.section &&
        excerpt.entryId === anchor.entryId &&
        excerpt.field === anchor.field &&
        excerpt.excerpt.includes(anchor.excerpt) &&
        (newer
          ? checkpoint !== null || excerpt.excerpt === anchor.excerpt
          : finding.id.endsWith(`:${excerpt.id}`)),
    );
    const context =
      candidates.length === 1 || bulletId ? candidates[0] : undefined;
    if (!context)
      return { changed: { status: "changed" as const, currentText: null } };
    const included = new Set([context.id]);
    let length = context.excerpt.length;
    for (const part of entryParts) {
      if (
        part.id === context.id ||
        part.section !== context.section ||
        part.entryId !== context.entryId ||
        part.field !== context.field
      )
        continue;
      if (length + part.excerpt.length + 2 > 6000) continue;
      included.add(part.id);
      length += part.excerpt.length + 2;
    }
    const entryContext = entryParts.find(
      (part) =>
        part.contextId === context.contextId && part.context !== undefined,
    )?.context;
    const reviewContext =
      entryContext && entryContext.length <= 6000
        ? entryContext
        : entryParts
            .filter((part) => included.has(part.id))
            .map((part) => part.excerpt)
            .join("\n\n");
    let target: RewriteTarget;
    try {
      target = rewriteTarget(saved.document, anchor, bulletId);
    } catch {
      throw new BadRequestException(
        "This passage cannot be safely isolated. Open it in Content to edit it directly.",
      );
    }
    const actionSections = ["experience", "projects", "volunteering"];
    const otherOpeningVerbs = actionSections.includes(context.section)
      ? [
          ...new Set(
            entryParts.flatMap((part) => {
              if (
                part.id === context.id ||
                !actionSections.includes(part.section)
              )
                return [];
              const verb = recognizedOpeningVerb(part.excerpt);
              return verb ? [verb] : [];
            }),
          ),
        ]
      : [];
    const configuration = this.ai.configuration();
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          revision: saved.draftRevision,
          finding,
          target,
          context: reviewContext,
          otherOpeningVerbs,
          configuration,
        }),
      )
      .digest("hex");
    return {
      target,
      finding,
      relatedFindings: report.checks
        .filter(
          (check) =>
            check.id !== finding.id &&
            check.source === "ai" &&
            check.rating !== null &&
            check.rating < 5 &&
            check.state !== "not-assessed" &&
            ((finding.reviewUnitId &&
              check.reviewUnitId === finding.reviewUnitId) ||
              (check.evidence[0]?.section === anchor.section &&
                check.evidence[0]?.entryId === anchor.entryId &&
                check.evidence[0]?.field === anchor.field &&
                check.evidence[0]?.excerpt === anchor.excerpt)),
        )
        .map((check) =>
          [check.label, check.reviewerNote, check.reason, check.action]
            .filter(Boolean)
            .join(" "),
        ),
      preview: rewritePreviewSchema.parse({
        expectedRevision: saved.draftRevision,
        fingerprint,
        before: target.before.replace(/\s+/gu, " ").trim(),
        context: reviewContext,
        otherOpeningVerbs,
        label: context.label ?? "Resume writing",
      }),
    };
  }
  async preview(
    ownerId: string,
    resumeId: string,
    runId: string,
    checkId: string,
  ) {
    const source = await this.source(ownerId, resumeId, runId, checkId);
    return source.changed ?? source.preview;
  }

  async generate(
    ownerId: string,
    resumeId: string,
    runId: string,
    checkId: string,
    fingerprint: string,
    detail: string,
    previousDraftId?: string,
  ) {
    if (this.generating.has(ownerId))
      throw new ServiceUnavailableException(
        "Wait for your current suggestion to finish.",
      );
    this.generating.add(ownerId);
    try {
      const source = await this.source(ownerId, resumeId, runId, checkId);
      if (source.changed)
        throw new ConflictException("This passage has changed.");
      const { target, finding, preview } = source;
      if (fingerprint !== preview.fingerprint)
        throw new ConflictException(
          "The text or AI settings changed. Review the text again.",
        );
      const prior = previousDraftId
        ? this.pending.get(previousDraftId)
        : undefined;
      if (
        previousDraftId &&
        (!prior ||
          prior.expiresAt <= Date.now() ||
          prior.ownerId !== ownerId ||
          prior.resumeId !== resumeId ||
          prior.fingerprint !== fingerprint)
      )
        throw new GoneException(
          "This draft is no longer available. Generate a new suggestion.",
        );
      let result: {
        replacement: string | null;
        question: string | null;
        example?: string | null;
        explanation?: string | null;
        needsFactReview?: boolean;
      };
      try {
        result = await this.ai.suggestRewrite({
          before: preview.before,
          context: preview.context,
          section: target.anchor.section,
          rule: finding.id.split(":")[0],
          issue: [finding.reason, finding.reviewerNote, finding.action]
            .filter(Boolean)
            .join(" "),
          relatedFindings: source.relatedFindings,
          otherOpeningVerbs: preview.otherOpeningVerbs,
          detail,
          ...(prior && {
            previousDraft: prior.replacement,
            previousQuestion: prior.question ?? undefined,
          }),
          label: preview.label,
        });
      } catch {
        throw new ServiceUnavailableException(
          "AI could not prepare a draft. Your instructions are still here. Try again later.",
        );
      }
      if (!result.replacement?.trim() && !result.question?.trim())
        throw new ServiceUnavailableException(
          "AI did not return a draft. Try again.",
        );
      const current = await this.resumes.get(ownerId, resumeId);
      if (current.locked || current.draftRevision !== preview.expectedRevision)
        throw new ConflictException(
          "The resume changed or was locked. Review its current version before using this draft.",
        );
      let reviewNote: string | null = result.needsFactReview
        ? "This draft includes hypothetical or unverified details. Check them before applying."
        : null;
      if (result.replacement?.trim()) {
        try {
          validateRewriteFacts(preview.before, detail, result.replacement);
        } catch (error) {
          // Free-form editing instructions may deliberately add or change facts.
          // Preserve the draft for explicit human review; never auto-apply it.
          reviewNote ??= rewriteReviewNote(error);
        }
      }
      const id = result.replacement ? randomUUID() : null;
      if (result.replacement && id) {
        this.remember({
          question: result.question,
          fingerprint,
          id,
          ownerId,
          resumeId,
          revision: preview.expectedRevision,
          target,
          replacement: result.replacement,
        });
      }
      if (prior && !id) prior.question = result.question;
      return rewriteSuggestionSchema.parse({
        outcome: result.replacement
          ? reviewNote
            ? "needs-review"
            : "suggested"
          : "needs-detail",
        reviewNote,
        id,
        before: preview.before,
        replacement: result.replacement,
        question: result.question,
        example: result.question
          ? result.example?.trim() ||
            rewriteGuidance(
              finding.id.split(":")[0],
              preview.context,
              preview.before,
            ).example
          : null,
        explanation: result.explanation,
        expectedRevision: preview.expectedRevision,
      });
    } finally {
      this.generating.delete(ownerId);
    }
  }

  async openingVerbs(
    ownerId: string,
    resumeId: string,
    runId: string,
    checkId: string,
    expectedRevision: number,
  ) {
    if (this.generating.has(ownerId))
      throw new ServiceUnavailableException("Wait for the current suggestion.");
    this.generating.add(ownerId);
    try {
      const report = await this.analysis.getRun(ownerId, resumeId, runId);
      const tip = report.checks.find(
        (check) =>
          check.id === checkId &&
          check.source === "advisory" &&
          check.id.startsWith("opening-verb:"),
      );
      if (!tip || report.status !== "complete")
        throw new BadRequestException("Choose a repeated opening verb.");
      const saved = await this.resumes.get(ownerId, resumeId);
      if (
        saved.locked ||
        saved.draftRevision !== expectedRevision ||
        report.draftRevision > expectedRevision
      )
        throw new ConflictException("The resume changed or is locked.");
      const snapshot = await this.resumes.getRenderSnapshot(
        ownerId,
        resumeId,
        expectedRevision,
      );
      const excerpts = reportExcerpts(
        reportContentForDraft(snapshot.draft, snapshot.layout),
      );
      const counts = new Map<string, number>();
      for (const part of excerpts) {
        const word = recognizedOpeningVerb(part.excerpt);
        if (word) counts.set(word, (counts.get(word) ?? 0) + 1);
      }
      const verb = checkId.slice("opening-verb:".length);
      const targets: RewriteTarget[] = [];
      for (const anchor of tip.evidence) {
        if (
          !excerpts.some(
            (p) =>
              p.section === anchor.section &&
              p.entryId === anchor.entryId &&
              p.field === anchor.field &&
              p.excerpt === anchor.excerpt,
          )
        )
          continue;
        try {
          const target = rewriteTarget(saved.document, anchor);
          if (target.before.match(/^[a-z]+\b/iu)?.[0].toLowerCase() === verb)
            targets.push(target);
        } catch {
          /* Ambiguous or changed text must be left alone. */
        }
      }
      const empty = { id: null, expectedRevision, changes: [] };
      if (targets.length < 3) return empty;
      const frequent = [...counts]
        .filter(([, n]) => n >= 2)
        .map(([word]) => word);
      let verbs: string[];
      try {
        verbs = await this.ai.suggestOpeningVerbs(
          targets.map((target) => target.anchor.excerpt),
          frequent,
        );
      } catch {
        throw new ServiceUnavailableException(
          "AI could not suggest opening verbs. Try again.",
        );
      }
      const equivalentActions = [
        ["build", "create", "develop", "implement"],
        ["built", "created", "developed", "implemented"],
        ["maintain", "support"],
        ["maintained", "supported"],
        ["test", "verify", "validate"],
        ["tested", "verified", "validated"],
        ["design", "devise"],
        ["designed", "devised"],
        ["improve", "refine", "optimize"],
        ["improved", "refined", "optimized"],
      ];
      const equivalents = equivalentActions.find((group) =>
        group.includes(verb),
      ) ?? [verb];
      const chosen = new Set<string>();
      const edits = targets.flatMap((target, index) => {
        const proposed = verbs[index]?.toLowerCase();
        if (
          !proposed ||
          !/^[a-z]{2,24}$/u.test(proposed) ||
          proposed === verb ||
          !equivalents.includes(proposed) ||
          chosen.has(proposed) ||
          (counts.get(proposed) ?? 0) >= 2
        )
          return [];
        const word = /^[A-Z]/u.test(target.before)
          ? proposed[0].toUpperCase() + proposed.slice(1)
          : proposed;
        chosen.add(proposed);
        counts.set(proposed, (counts.get(proposed) ?? 0) + 1);
        return [
          { target, replacement: target.before.replace(/^[a-z]+/iu, word) },
        ];
      });
      // If the model replaced every opener, keep the first occurrence in resume order.
      // An original already retained by the model or validation satisfies this rule.
      if (edits.length === targets.length) edits.shift();
      if (!edits.length) return empty;
      const id = randomUUID();
      this.remember({
        id,
        ownerId,
        resumeId,
        revision: expectedRevision,
        fingerprint: id,
        question: null,
        ...edits[0],
        additionalEdits: edits.slice(1),
      });
      return {
        id,
        expectedRevision,
        changes: edits.map((edit) => ({
          before: edit.target.before,
          after: edit.replacement,
        })),
      };
    } finally {
      this.generating.delete(ownerId);
    }
  }

  async apply(
    ownerId: string,
    resumeId: string,
    id: string,
    expectedRevision: number,
  ) {
    if (this.applying.has(id))
      throw new ConflictException("This suggestion is already being applied.");
    this.applying.add(id);
    try {
      const pending = this.pending.get(id);
      if (
        !pending ||
        pending.ownerId !== ownerId ||
        pending.resumeId !== resumeId ||
        pending.expiresAt < Date.now()
      )
        throw new GoneException("This suggestion expired. Generate a new one.");
      const saved = await this.resumes.get(ownerId, resumeId);
      if (pending.expiresAt <= Date.now() || this.pending.get(id) !== pending)
        throw new GoneException("This suggestion expired. Generate a new one.");
      if (
        saved.locked ||
        saved.draftRevision !== pending.revision ||
        expectedRevision !== pending.revision
      )
        throw new ConflictException(
          "The resume changed or was locked. Generate a new suggestion.",
        );
      let document: ResumeDocument;
      try {
        document = applyRewrite(
          saved.document,
          pending.target,
          pending.replacement,
        );
        for (const edit of pending.additionalEdits ?? []) {
          const target = rewriteTarget(document, edit.target.anchor);
          if (target.before !== edit.target.before)
            throw new Error("The passage changed.");
          document = applyRewrite(document, target, edit.replacement);
        }
        document = resumeDocumentSchema.parse(document);
      } catch {
        throw new ConflictException(
          "The passage changed. Generate a new suggestion.",
        );
      }
      await this.checkpoints.create(
        ownerId,
        resumeId,
        id,
        "Before AI suggestion",
        expectedRevision,
      );
      if (pending.expiresAt <= Date.now() || this.pending.get(id) !== pending)
        throw new GoneException("This suggestion expired. Generate a new one.");
      const summary = await this.resumes.save(
        ownerId,
        resumeId,
        expectedRevision,
        saved.title,
        document,
      );
      this.removePending(id);
      return { ...summary, document };
    } finally {
      this.applying.delete(id);
    }
  }
}
