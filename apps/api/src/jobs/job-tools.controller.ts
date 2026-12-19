import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpException,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  ServiceUnavailableException,
  StreamableFile,
  UnauthorizedException,
} from "@nestjs/common";
import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { prepareProfile, profileEntries } from "./job-profile";
import { z } from "zod";
import {
  jobDraftBrief,
  jobChangeSchema,
  jobDocumentTitle,
} from "@ogma/contracts/jobs";
import type { OwnerRequest } from "../owner-auth/owner-auth.guard";
import { DatabaseService } from "../database/database.service";
import { lockEvidenceWrites } from "../database/evidence-write-lock";
import { DocumentPrototypeService } from "../document-prototype/document-prototype.service";
import { ResumeAnalysisAiService } from "../resumes/ai/resume-analysis-ai.service";
import { aiFailure } from "../resumes/ai/resume-ai-errors";
import {
  assertCurrentMaterialSource,
  lockJobForMaterialWrite,
  workspace,
  record,
  jsonObject,
} from "./job-materials";
import { compare, generate, recommended } from "./job-fit";
import { evidence, tailored } from "./job-evidence";
import { fitLetter, letterHtml } from "./letter";
import { exportResume } from "../resume-layouts/resume-export";

const operation = z.object({
  action: z.enum([
    "compare",
    "letter",
    "tailor",
    "saveLetter",
    "saveTailor",
    "pdf",
    "attach",
    "copy",
    "resume",
  ]),
  token: z.string(),
  source: z.union([z.uuid(), z.literal("profile")]).optional(),
  text: z.string().max(6000).default(""),
  instructions: z.string().max(1200).default(""),
  passage: z.int().nonnegative().nullable().default(null),
  changes: z.array(jobChangeSchema).max(10).default([]),
  selected: z.array(z.int().nonnegative()).max(453).default([]),
  comparisonIds: z.array(z.uuid()).min(1).optional(),
});
const input = operation.extend({ approval: z.string().max(80).optional() });
const providerActions = new Set(["compare", "letter", "tailor"]);
const localApprovalKey = randomBytes(32);
const approvalLifetime = 5 * 60_000;

function approvalSignature(
  ownerId: string,
  jobId: string,
  request: z.infer<typeof operation>,
  expiresAt: number,
) {
  return createHmac(
    "sha256",
    process.env.JOB_AI_CONSENT_SECRET || localApprovalKey,
  )
    .update(JSON.stringify([ownerId, jobId, request, expiresAt]))
    .digest();
}

@Controller("jobs/:id/tools")
export class JobToolsController {
  private running = new Set<string>();
  constructor(
    private db: DatabaseService,
    private ai: ResumeAnalysisAiService,
    private documents: DocumentPrototypeService,
  ) {}
  private load(request: OwnerRequest, id: string) {
    if (!request.ownerId) throw new UnauthorizedException();
    const owner = request.ownerId;
    return this.db.$transaction(
      (tx) => workspace(tx, owner, id, this.ai.configuration()),
      { isolationLevel: "RepeatableRead" },
    );
  }
  @Get()
  async read(@Req() req: OwnerRequest, @Param("id", ParseUUIDPipe) id: string) {
    return (await this.load(req, id)).view;
  }
  @Post("consent")
  async consent(
    @Req() req: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const parsed = operation.safeParse(body);
    if (!parsed.success || !providerActions.has(parsed.data.action))
      throw new BadRequestException();
    const request = parsed.data;
    const { job, view, comparisonCandidates } = await this.load(req, id);
    if (job.archived || request.token !== view.token)
      throw new ConflictException();
    if (!job.description) throw new BadRequestException();
    if (request.action === "compare") {
      const ids = request.comparisonIds;
      if (
        !ids ||
        comparisonCandidates.filter((candidate) => ids.includes(candidate.id))
          .length !== ids.length
      )
        throw new BadRequestException();
    } else if (
      !request.source ||
      ![
        view.profile?.id,
        ...view.candidates.map((candidate) => candidate.id),
        ...view.history.filter((m) => m.kind === "letter").map((m) => m.id),
      ].includes(request.source)
    )
      throw new NotFoundException();
    const expiresAt = Date.now() + approvalLifetime;
    return {
      approval: `${expiresAt}.${approvalSignature(job.ownerId, id, request, expiresAt).toString("hex")}`,
    };
  }
  @Post()
  async run(
    @Req() req: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const parsed = input.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    const { approval, ...request } = parsed.data;
    const { action, source, token, text, instructions, passage, changes } =
      request;
    const w = await this.load(req, id);
    const { job, posting, view, sources, saved } = w;
    const { ownerId } = job;
    const previous = saved.find((m) => m.view.id === source);
    const usesIndependentSource =
      (action === "saveLetter" || action === "saveTailor") &&
      source &&
      source !== "profile";
    if (
      (token !== view.token &&
        !(
          usesIndependentSource && token.split(".")[0] === w.storedSourceToken
        )) ||
      (job.archived && !["pdf", "resume"].includes(action))
    )
      throw new ConflictException();
    const config = this.ai.configuration();
    const write = record.bind(null, this.db, w, config);
    if (action === "pdf") {
      const history = previous?.view.kind === "letter" ? previous : undefined;
      const content = text || history?.view.text || "";
      const cv = history
        ? evidence(history.document)
        : sources.get(source ?? "");
      if (!cv || !content.trim()) throw new BadRequestException();
      const html = letterHtml(
        cv.resolved.content.contact,
        history?.company ?? job.company,
        history?.role ?? job.role,
        content,
      );
      return new StreamableFile(
        await this.documents.printPdf(html, fitLetter),
        {
          type: "application/pdf",
          disposition: 'inline; filename="cover-letter.pdf"',
        },
      );
    }
    if (action === "resume" && source) {
      const cv =
        previous?.view.kind === "tailor"
          ? evidence(previous.document)
          : sources.get(source);
      if (!cv || source === "profile") throw new NotFoundException();
      return exportResume(this.documents, cv.resolved, cv.layout, "pdf");
    }
    const usesAi = providerActions.has(action);
    if (usesAi) {
      if (!job.description) throw new BadRequestException();
      const [, expiry, signature] =
        /^(\d{13})\.([0-9a-f]{64})$/u.exec(approval ?? "") ?? [];
      const expiresAt = Number(expiry);
      if (
        !signature ||
        expiresAt <= Date.now() ||
        !timingSafeEqual(
          Buffer.from(signature, "hex"),
          approvalSignature(ownerId, id, request, expiresAt),
        )
      )
        throw new ConflictException();
      if (this.running.has(ownerId)) throw new ConflictException();
      this.running.add(ownerId);
    }
    try {
      if (action === "compare") {
        const ids = parsed.data.comparisonIds;
        const active = w.comparisonCandidates.filter((c) =>
          ids?.includes(c.id),
        );
        if (!active.length || ids?.length !== active.length)
          throw new BadRequestException();
        const current = view.history.find(
          (m) => m.kind === "match" && !m.stale,
        );
        const existing = view.history.find(
          (m) =>
            m.kind === "match" &&
            !m.stale &&
            m.candidates?.length === active.length &&
            m.candidates.every((c, i) => active[i].id === c.id),
        );
        if (existing) {
          if (existing.id === current?.id) return existing;
          return await write(null, {
            kind: "match",
            source: existing.source,
            title: existing.title,
            totalCandidates: existing.totalCandidates,
            candidates: existing.candidates,
          });
        }
        const fits = await compare(
          this.ai,
          job.description,
          active.map((c) => c.lines),
        );
        const winner = recommended(
          fits,
          (index) => !w.reservedSourceIds.has(active[index].id),
        );
        return await write(null, {
          kind: "match",
          source: "",
          title: "Job Match",
          totalCandidates:
            active.length < w.comparisonCandidates.length
              ? w.comparisonCandidates.length
              : undefined,
          candidates: active.map((c, i) => ({
            ...c,
            fit: fits[i],
            recommended: i === winner,
          })),
        });
      }
      const priorLetter =
        previous?.view.kind === "letter" ? previous : undefined;
      const cv = priorLetter
        ? evidence(priorLetter.document)
        : sources.get(source ?? "");
      const candidate =
        priorLetter?.view ??
        (source === "profile"
          ? view.profile
          : view.candidates.find((c) => c.id === source));
      if (priorLetter && priorLetter.fingerprint !== w.fingerprint)
        throw new ConflictException();
      if (!source || !cv || !candidate) throw new NotFoundException();
      const title = jobDocumentTitle(
        job.submissions.find((s) => s.id === source)?.resumeTitle ??
          candidate.title,
        job.company,
      );
      if (action === "letter") {
        const parts = text.trim().split(/\n\s*\n/u);
        if (passage !== null && !parts[passage])
          throw new BadRequestException();
        const result = await generate(
          this.ai,
          "Compose a one-page professional cover letter for the role using concrete resume evidence. Aim for 220–300 words in three or four short body paragraphs. Plain text, blank line between paragraphs, include salutation and closing without name, subject, placeholders or address. If a draft is given, follow editing instructions. When passage is a number return ONLY the replacement paragraph at that zero-based index.",
          {
            ...posting,
            description: jobDraftBrief(job.description, view.history),
            evidence: [...new Set(cv.lines)],
            draft: parts,
            passage,
            instructions,
          },
          z
            .object({ text: z.string() })
            .refine(
              ({ text }) =>
                passage === null ||
                !/\n\s*\n|\u2029/u.test(
                  text.trim().replace(/\r\n?|\u2028/gu, "\n"),
                ),
            ),
          "cover_letter",
          passage === null ? 1400 : 900,
        );
        if (!result.text.trim()) throw new Error();
        if (passage !== null) parts[passage] = result.text.trim();
        return {
          text: z
            .string()
            .max(6000)
            .parse(passage === null ? result.text.trim() : parts.join("\n\n")),
        };
      }
      if (action === "saveLetter" && text.trim())
        return await write(cv.document, {
          kind: "letter",
          source,
          title,
          text: text.trim(),
        });
      if (
        source === "profile" &&
        (action === "tailor" || action === "saveTailor")
      ) {
        const before = cv.resolved.content.summary;
        if (action === "tailor") {
          const result = await generate(
            this.ai,
            "Build a job-specific resume. Select relevant entry indexes, keeping essential work history, education and relevant transferable skills. Use at least one entry if available. Write a 2–3 sentence summary grounded in those entries and the source summary. Do not claim a new role, missing qualifications or tenure. If no defensible connection exists return empty summary and selection. Follow refinement instructions without adding facts.",
            {
              ...posting,
              description: jobDraftBrief(job.description, view.history),
              summary: before,
              entries: profileEntries(cv).map(({ index, lines }) => ({
                index,
                lines,
              })),
              prior: changes[0]?.after,
              instructions,
            },
            z.strictObject({
              summary: z.string().max(1200),
              selected: z.array(z.int().nonnegative()).max(453),
            }),
            "job_profile",
            900,
          );
          const after = result.summary.trim();
          if (!after) return { changes: [] };
          const proposed = prepareProfile(cv, job.role, after, result.selected);
          return {
            changes: [{ index: 0, before, after }],
            selected: result.selected,
            included: proposed.lines,
          };
        }
        const change = changes[0];
        if (
          changes.length !== 1 ||
          change.index !== 0 ||
          change.before !== before
        )
          throw new ConflictException();
        const next = prepareProfile(
          cv,
          job.role,
          change.after,
          parsed.data.selected,
        );
        return await write(next.document, {
          kind: "tailor",
          title,
          source,
          changes,
        });
      }
      if (action === "tailor") {
        const excerpts = cv.editable();
        if (!excerpts.length) return { changes: [] };
        const editable = excerpts.map(
          (e, index) => [index, e.label + " — " + e.excerpt] as const,
        );
        const repeated = new Set(editable.map(([, line]) => line));
        const result = await generate(
          this.ai,
          "Suggest at most four materially helpful replacements highlighting existing relevant experience. Editable items are [index, label — passage]. Return only the rewritten passage without label or bullet marker, preserving all facts, language and numbers. Use only supplied indexes. Return empty changes if no useful change. Follow instructions to refine previous changes.",
          {
            ...posting,
            description: jobDraftBrief(job.description, view.history),
            evidence: [...new Set(cv.lines)].filter(
              (line) => !repeated.has(line),
            ),
            editable,
            changes: changes.map(({ index, after }) => ({ index, after })),
            instructions,
          },
          z.object({
            changes: z.array(
              z.object({ index: z.number(), after: z.string() }),
            ),
          }),
          "job_tailor",
          1600,
        );
        const proposed = result.changes.slice(0, 4).flatMap((c) => {
          const before = excerpts[c.index]?.excerpt;
          const after = c.after.trim().replace(/^•\s+/u, "");
          if (!before || before === after) return [];
          return [jobChangeSchema.parse({ ...c, before, after })];
        });
        tailored(cv, proposed);
        return { changes: proposed };
      }
      if (action === "saveTailor" && changes.length) {
        const excerpts = cv.editable();
        if (changes.some((c) => excerpts[c.index]?.excerpt !== c.before))
          throw new ConflictException();
        const next = tailored(cv, changes);
        return await write(next.document, {
          kind: "tailor",
          source,
          title,
          changes,
        });
      }
      if (previous?.view.kind !== "tailor") throw new BadRequestException();
      if (action === "copy") {
        return await this.db.$transaction(async (tx) => {
          await lockJobForMaterialWrite(tx, job);
          const current = await tx.job.findUnique({
            where: {
              id,
              ownerId,
              revision: job.revision,
              creationId: job.creationId,
              archived: false,
              materials: { some: { id: previous.view.id, kind: "tailor" } },
            },
            select: { id: true },
          });
          if (!current) throw new ConflictException();
          await lockEvidenceWrites(tx, ownerId, "resumes");
          if (previous.view.resumeId) {
            const copy = await tx.resume.findUnique({
              where: { id: previous.view.resumeId, ownerId },
              select: { id: true },
            });
            if (!copy) throw new ConflictException();
            return copy;
          }
          return tx.resume.upsert({
            where: { id: previous.copyId, ownerId },
            create: {
              id: previous.copyId,
              ownerId,
              title: title.slice(0, 80),
              document: jsonObject(previous.document),
            },
            update: {},
            select: { id: true },
          });
        });
      }
      if (action === "attach") {
        if (!view.history.some((m) => m.id === previous.view.id && !m.stale))
          throw new ConflictException();
        return await this.db.$transaction(
          async (tx) => {
            const updated = await tx.job.updateMany({
              where: {
                id,
                ownerId,
                revision: job.revision,
                creationId: job.creationId,
                archived: false,
              },
              data: { revision: { increment: 1 } },
            });
            if (!updated.count) throw new ConflictException();
            await assertCurrentMaterialSource(tx, ownerId, previous, saved);
            return tx.jobSubmission.create({
              data: {
                id: randomUUID(),
                jobId: id,
                jobRevision: job.revision + 1,
                checkpointName: title,
                resumeTitle: title,
                draftRevision: previous.view.version,
                document: jsonObject(cv.document),
                resolved: jsonObject(cv.resolved),
                layoutVersion: 1,
                ...posting,
                postingUrl: job.postingUrl,
              },
              select: { id: true },
            });
          },
          { isolationLevel: "ReadCommitted" },
        );
      }
      throw new BadRequestException();
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        ["P2002", "P2034"].includes(String(error.code))
      )
        throw new ConflictException();
      if (error instanceof HttpException) throw error;
      if (usesAi)
        throw new ServiceUnavailableException({ issue: aiFailure(error) });
      throw error;
    } finally {
      if (usesAi) this.running.delete(ownerId);
    }
  }
}
