import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { z } from "zod";
import type { OwnerRequest } from "../owner-auth/owner-auth.guard";
import { fetchPosting } from "./posting";

const requestSchema = z.object({
  postingUrl: z.string().trim().min(1).max(2000),
});

@Controller("jobs")
export class PostingController {
  @Post("posting")
  read(@Req() request: OwnerRequest, @Body() body: unknown) {
    if (!request.ownerId) throw new UnauthorizedException();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException("Check the posting link.");
    return fetchPosting(parsed.data.postingUrl);
  }
}
