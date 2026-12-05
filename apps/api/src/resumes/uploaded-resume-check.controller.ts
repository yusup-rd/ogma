import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { z } from "zod";
import type { OwnerRequest } from "../owner-auth/owner-auth.guard";
import { UploadedResumeCheckService } from "./uploaded-resume-check.service";

const uploadSchema = z.object({
  name: z.string().trim().min(1).max(160),
  format: z.enum(["pdf", "docx"]),
  base64: z.string().min(4).max(1_398_104),
});
const runSchema = z.object({
  includeAi: z.boolean(),
  consentFingerprint: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
function owner(request: OwnerRequest) {
  if (!request.ownerId) throw new UnauthorizedException();
  return request.ownerId;
}
function bodyFor<T>(schema: z.ZodType<T>, body: unknown) {
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException("Invalid uploaded check details.");
  return parsed.data;
}

@Controller("resume-check/uploads")
export class UploadedResumeCheckController {
  constructor(private readonly uploads: UploadedResumeCheckService) {}

  @Post()
  upload(@Req() request: OwnerRequest, @Body() body: unknown) {
    return this.uploads.upload(owner(request), bodyFor(uploadSchema, body));
  }
  @Get(":id")
  review(@Req() request: OwnerRequest, @Param("id", ParseUUIDPipe) id: string) {
    return this.uploads.review(owner(request), id);
  }
  @Get(":id/analysis")
  latest(@Req() request: OwnerRequest, @Param("id", ParseUUIDPipe) id: string) {
    return this.uploads.latest(owner(request), id);
  }
  @Post(":id/consent")
  consent(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.uploads.consent(owner(request), id);
  }
  @Post(":id/analysis")
  run(
    @Req() request: OwnerRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const parsed = bodyFor(runSchema, body);
    return this.uploads.run(
      owner(request),
      id,
      parsed.includeAi,
      parsed.consentFingerprint,
    );
  }
}
