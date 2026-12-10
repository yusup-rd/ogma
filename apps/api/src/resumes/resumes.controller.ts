import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import {
  resumeDocumentSchema,
  titleSchema,
} from "@ogma/contracts/resume-workspace";
import { z } from "zod";
import type { Response } from "express";
import { DocumentPrototypeService } from "../document-prototype/document-prototype.service";
import type { OwnerRequest } from "../owner-auth/owner-auth.guard";
import { exportResume } from "../resume-layouts/resume-export";
import { paginateResume } from "../resume-layouts/paginate-resume";
import { renderResumeLayout } from "../resume-layouts/render-resume-layout";
import { ResumesService } from "./resumes.service";
import { ResumeCheckpointsService } from "./resume-checkpoints.service";
import { ResumeAnalysisService } from "./resume-analysis.service";
import { ResumeSuggestionsService } from "./ai/resume-suggestions.service";
import { ResumeImportService } from "./resume-import.service";
import { libraryEntryContentSchema } from "@ogma/contracts/content-library";

const createSchema = z.object({
  id: z.uuid(),
  title: titleSchema,
  document: resumeDocumentSchema.optional(),
});
const suggestionSourceSchema = z.object({
  checkId: z.string().min(1).max(100),
});
const suggestionGenerateSchema = suggestionSourceSchema.extend({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  previousDraftId: z.uuid().optional(),
  detail: z.string().trim().max(1000).default(""),
});
const duplicateSchema = z.object({ id: z.uuid() });
const archiveSchema = z.object({
  archived: z.boolean(),
  expectedRevision: z.int().positive().max(2_147_483_646),
});
const revisionSchema = z.int().positive().max(2_147_483_646);
const exportSchema = z.object({ expectedRevision: revisionSchema });
const newCheckpointSchema = exportSchema.extend({
  id: z.uuid(),
  name: titleSchema,
});
const restoreCheckpointSchema = exportSchema.extend({ id: z.uuid() });
const saveSchema = z.object({
  expectedRevision: revisionSchema,
  title: titleSchema,
  document: resumeDocumentSchema,
});
const lockSchema = z.discriminatedUnion("locked", [
  z.object({ locked: z.literal(true), expectedRevision: revisionSchema }),
  saveSchema.extend({ locked: z.literal(false) }),
]);

function readBody<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body);
  if (!result.success) throw new BadRequestException("Invalid resume details.");
  return result.data;
}

function ownerIdFor(request: OwnerRequest) {
  if (!request.ownerId) throw new UnauthorizedException();
  return request.ownerId;
}

@Controller("resumes")
export class ResumesController {
  constructor(
    private readonly resumes: ResumesService,
    private readonly documents: DocumentPrototypeService,
    private readonly checkpoints: ResumeCheckpointsService,
    private readonly analysis: ResumeAnalysisService,
    private readonly imports: ResumeImportService,
    private readonly suggestions: ResumeSuggestionsService,
  ) {}

  @Get()
  list(@Req() request: OwnerRequest, @Query("archived") archived?: string) {
    return this.resumes.list(ownerIdFor(request), archived === "true");
  }

  @Post()
  create(@Req() request: OwnerRequest, @Body() body: unknown) {
    const { id, title, document } = readBody(createSchema, body);
    return this.resumes.create(ownerIdFor(request), id, title, document);
  }

  @Post("import")
  commitImport(@Req() request: OwnerRequest, @Body() body: unknown) {
    const parsed = readBody(
      createSchema.extend({
        document: resumeDocumentSchema,
        libraryEntries: z
          .array(z.object({ id: z.uuid(), content: libraryEntryContentSchema }))
          .max(400),
      }),
      body,
    );
    return this.imports.commit(
      ownerIdFor(request),
      parsed.id,
      parsed.title,
      parsed.document,
      parsed.libraryEntries,
    );
  }

  @Get(":id")
  get(@Req() request: OwnerRequest, @Param("id", ParseUUIDPipe) id: string) {
    return this.resumes.get(ownerIdFor(request), id);
  }

  @Get(":id/page-count")
  pageCount(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.resumes.getPageCount(ownerIdFor(request), id);
  }

  @Post(":id/export/:format")
  async export(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("format") format: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (format !== "pdf" && format !== "docx")
      throw new BadRequestException("Unknown export format.");
    const { expectedRevision } = readBody(exportSchema, body);
    const { draft, layout, revision } = await this.resumes.getRenderSnapshot(
      ownerIdFor(request),
      id,
      expectedRevision,
    );
    response.setHeader("X-Ogma-Draft-Revision", revision);
    return exportResume(this.documents, draft, layout, format);
  }

  @Get(":id/analysis/:format")
  async latestAnalysis(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("format") format: string,
  ) {
    return this.analysis.latest(
      ownerIdFor(request),
      id,
      readBody(z.enum(["pdf", "docx"]), format),
    );
  }

  @Post(":id/analysis-consent")
  analysisConsent(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { expectedRevision } = readBody(exportSchema, body);
    return this.analysis.consent(ownerIdFor(request), id, expectedRevision);
  }

  @Post(":id/analysis-runs/:runId/suggestion-preview")
  suggestionPreview(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("runId", ParseUUIDPipe) runId: string,
    @Body() body: unknown,
  ) {
    const { checkId } = readBody(suggestionSourceSchema, body);
    return this.suggestions.preview(ownerIdFor(request), id, runId, checkId);
  }
  @Post(":id/analysis-runs/:runId/opening-verbs")
  openingVerbs(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("runId", ParseUUIDPipe) runId: string,
    @Body() body: unknown,
  ) {
    const { checkId, expectedRevision } = readBody(
      suggestionSourceSchema.extend({ expectedRevision: revisionSchema }),
      body,
    );
    return this.suggestions.openingVerbs(
      ownerIdFor(request),
      id,
      runId,
      checkId,
      expectedRevision,
    );
  }
  @Post(":id/analysis-runs/:runId/suggestions")
  generateSuggestion(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("runId", ParseUUIDPipe) runId: string,
    @Body() body: unknown,
  ) {
    const { checkId, fingerprint, detail, previousDraftId } = readBody(
      suggestionGenerateSchema,
      body,
    );
    return this.suggestions.generate(
      ownerIdFor(request),
      id,
      runId,
      checkId,
      fingerprint,
      detail,
      previousDraftId,
    );
  }
  @Post(":id/suggestions/:suggestionId/apply")
  applySuggestion(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("suggestionId", ParseUUIDPipe) suggestionId: string,
    @Body() body: unknown,
  ) {
    const { expectedRevision } = readBody(exportSchema, body);
    return this.suggestions.apply(
      ownerIdFor(request),
      id,
      suggestionId,
      expectedRevision,
    );
  }

  @Get(":id/analysis-runs/:runId")
  analysisRun(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("runId", ParseUUIDPipe) runId: string,
  ) {
    return this.analysis.getRun(ownerIdFor(request), id, runId);
  }

  @Post(":id/analysis/:format")
  @HttpCode(202)
  runAnalysis(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("format") format: string,
    @Body() body: unknown,
  ) {
    const { expectedRevision, includeAi, consentFingerprint } = readBody(
      exportSchema.extend({
        includeAi: z.boolean().default(false),
        consentFingerprint: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
      }),
      body,
    );
    return this.analysis.run(
      ownerIdFor(request),
      id,
      expectedRevision,
      readBody(z.enum(["pdf", "docx"]), format),
      includeAi,
      consentFingerprint,
    );
  }

  @Get(":id/thumbnail")
  @Header("Content-Type", "text/html; charset=utf-8")
  @Header(
    "Content-Security-Policy",
    "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
  )
  @Header("Referrer-Policy", "no-referrer")
  async thumbnail(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("revision") revision?: string,
  ) {
    const { draft, layout } = await this.resumes.getRenderSnapshot(
      ownerIdFor(request),
      id,
      revision === undefined
        ? undefined
        : readBody(z.coerce.number().pipe(revisionSchema), revision),
    );
    return this.documents.prepareHtml(
      renderResumeLayout(draft, layout, true),
      paginateResume,
    );
  }

  @Patch(":id")
  save(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { expectedRevision, title, document } = readBody(saveSchema, body);
    return this.resumes.save(
      ownerIdFor(request),
      id,
      expectedRevision,
      title,
      document,
    );
  }

  @Post(":id/lock")
  setLocked(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const parsed = readBody(lockSchema, body);
    return this.resumes.setLocked(
      ownerIdFor(request),
      id,
      parsed.expectedRevision,
      parsed.locked,
      parsed.locked
        ? undefined
        : { title: parsed.title, document: parsed.document },
    );
  }

  @Post(":id/duplicate")
  duplicate(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const parsed = readBody(duplicateSchema, body);
    return this.resumes.duplicate(ownerIdFor(request), id, parsed.id);
  }

  @Post(":id/archive")
  archive(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { archived, expectedRevision } = readBody(archiveSchema, body);
    return this.resumes.setArchived(
      ownerIdFor(request),
      id,
      archived,
      expectedRevision,
    );
  }

  @Delete(":id")
  @HttpCode(204)
  deleteArchived(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { expectedRevision } = readBody(exportSchema, body);
    return this.resumes.deleteArchived(
      ownerIdFor(request),
      id,
      expectedRevision,
    );
  }

  @Get(":id/checkpoints")
  listCheckpoints(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.checkpoints.list(ownerIdFor(request), id);
  }

  @Post(":id/checkpoints")
  saveCheckpoint(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) resumeId: string,
    @Body() body: unknown,
  ) {
    const { id, name, expectedRevision } = readBody(newCheckpointSchema, body);
    return this.checkpoints.create(
      ownerIdFor(request),
      resumeId,
      id,
      name,
      expectedRevision,
    );
  }

  @Post(":id/checkpoints/:checkpointId/restore")
  restoreCheckpoint(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) resumeId: string,
    @Param("checkpointId", ParseUUIDPipe) checkpointId: string,
    @Body() body: unknown,
  ) {
    const { id, expectedRevision } = readBody(restoreCheckpointSchema, body);
    return this.checkpoints.restore(
      ownerIdFor(request),
      resumeId,
      checkpointId,
      id,
      expectedRevision,
    );
  }
}
