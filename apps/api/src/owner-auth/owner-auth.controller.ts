import { Controller, Get, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { PublicRoute } from "./owner-auth.guard";
import { OwnerAuthService } from "./owner-auth.service";

@Controller("auth")
export class OwnerAuthController {
  constructor(private readonly auth: OwnerAuthService) {}

  @Get("session")
  @PublicRoute(true)
  async session(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader("Cache-Control", "private, no-store");
    return {
      signedIn: Boolean(await this.auth.findOwnerId(request)),
      available: this.auth.available,
    };
  }
}
