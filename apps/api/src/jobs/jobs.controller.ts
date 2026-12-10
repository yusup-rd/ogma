import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  HttpCode,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import {
  createJobSchema,
  deleteJobSchema,
  updateJobSchema,
  recordSubmissionSchema,
} from "@ogma/contracts/jobs";
import { resumeDocumentSchema } from "@ogma/contracts/resume-workspace";
import type { z } from "zod";
import type { OwnerRequest } from "../owner-auth/owner-auth.guard";
import { DocumentPrototypeService } from "../document-prototype/document-prototype.service";
import { getResumeLayout } from "../resume-layouts/layout-catalog";
import { resolvedLayoutSnapshotV1Schema } from "../resume-layouts/layout-draft";
import { exportResume } from "../resume-layouts/resume-export";
import { JobsService } from "./jobs.service";

function ownerIdFor(request: OwnerRequest) {
  if (!request.ownerId) throw new UnauthorizedException();
  return request.ownerId;
}
function readBody<T>(
  schema: z.ZodType<T>,
  body: unknown,
  message = "Check the company, role, description and posting link.",
) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new BadRequestException(message);
  return parsed.data;
}

@Controller("jobs")
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    private readonly documents: DocumentPrototypeService,
  ) {}

  @Get()
  list(@Req() request: OwnerRequest, @Query("archived") archived?: string) {
    return this.jobs.list(
      ownerIdFor(request),
      archived === "all" ? "all" : archived === "true",
    );
  }
  @Post()
  create(@Req() request: OwnerRequest, @Body() body: unknown) {
    const { id, resume, ...details } = readBody(createJobSchema, body);
    return this.jobs.create(ownerIdFor(request), id, details, resume);
  }
  @Patch(":id")
  update(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { expectedRevision, archived, resume, ...details } = readBody(
      updateJobSchema,
      body,
    );
    return this.jobs.update(
      ownerIdFor(request),
      id,
      expectedRevision,
      details,
      archived,
      resume,
    );
  }
  @Delete(":id")
  @HttpCode(204)
  async deleteArchived(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { expectedRevision } = readBody(
      deleteJobSchema,
      body,
      "Refresh this application before deleting it.",
    );
    await this.jobs.deleteArchived(ownerIdFor(request), id, expectedRevision);
  }
  @Post(":id/submissions")
  record(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) jobId: string,
    @Body() body: unknown,
  ) {
    const { id, checkpointId, expectedRevision } = readBody(
      recordSubmissionSchema,
      body,
      "Check the submission ID, checkpoint ID and application revision.",
    );
    return this.jobs.recordSubmission(
      ownerIdFor(request),
      jobId,
      id,
      checkpointId,
      expectedRevision,
    );
  }
  @Get(":id/submissions/:submissionId/export/:format")
  async download(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) jobId: string,
    @Param("submissionId", ParseUUIDPipe) id: string,
    @Param("format") format: string,
  ) {
    if (format !== "pdf" && format !== "docx")
      throw new BadRequestException("Choose PDF or DOCX.");
    const snapshot = await this.jobs.submission(ownerIdFor(request), jobId, id);
    const document = resumeDocumentSchema.parse(snapshot.document);
    const layout = getResumeLayout(document.layoutId);
    if (!layout || snapshot.layoutVersion !== 1)
      throw new BadRequestException("This saved template is unavailable.");
    return exportResume(
      this.documents,
      resolvedLayoutSnapshotV1Schema.parse(snapshot.resolved),
      layout,
      format,
    );
  }
}
