import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createClerkClient } from "@clerk/backend";
import type { Request } from "express";
import { DatabaseService } from "../database/database.service";

const googleIssuer = "https://accounts.google.com";

function applicationOrigin(config: ConfigService) {
  const configured = config.get<string>("OGMA_PUBLIC_ORIGIN");
  const url = new URL(configured || "http://localhost:3000");
  const localHttp =
    process.env.NODE_ENV !== "production" &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (!localHttp && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (!configured && process.env.NODE_ENV === "production")
  )
    throw new Error(
      "OGMA_PUBLIC_ORIGIN must be the application's HTTPS origin.",
    );
  return url.origin;
}

@Injectable()
export class OwnerAuthService {
  readonly origin: string;
  readonly demoMode: boolean;
  private readonly demoOwnerId?: string;
  private readonly clerk?: ReturnType<typeof createClerkClient>;
  private readonly legacyGoogleSubject?: string;
  private readonly jwtKey?: string;

  constructor(
    config: ConfigService,
    private readonly database: DatabaseService,
  ) {
    this.origin = applicationOrigin(config);
    this.demoMode = config.get<string>("OGMA_DEMO_MODE")?.trim() === "true";
    this.demoOwnerId = config.get<string>("OGMA_DEMO_OWNER_ID")?.trim();
    const secretKey = config.get<string>("CLERK_SECRET_KEY")?.trim();
    const publishableKey = config.get<string>("CLERK_PUBLISHABLE_KEY")?.trim();
    if (!this.demoMode && secretKey && publishableKey)
      this.clerk = createClerkClient({ secretKey, publishableKey });
    this.jwtKey = config.get<string>("CLERK_JWT_KEY")?.trim();
    this.legacyGoogleSubject = config
      .get<string>("CLERK_LEGACY_GOOGLE_SUBJECT")
      ?.trim();
  }

  get available() {
    return this.demoMode || Boolean(this.clerk);
  }

  async findOwnerId(request: Request) {
    if (this.demoMode) {
      if (this.demoOwnerId) {
        const owner = await this.database.owner.findUnique({
          where: { id: this.demoOwnerId },
          select: { id: true },
        });
        if (!owner)
          throw new Error("OGMA_DEMO_OWNER_ID does not identify an owner.");
        return owner.id;
      }
      const identity = {
        identityIssuer: "ogma:demo",
        identitySubject: "public-demo",
      };
      const owner = await this.database.owner.upsert({
        where: { identityIssuer_identitySubject: identity },
        create: identity,
        update: {},
        select: { id: true },
      });
      return owner.id;
    }
    const clerk = this.clerk;
    if (!clerk) return undefined;
    const { authorization, cookie } = request.headers;
    if (!authorization && !cookie) return undefined;

    const headers = new Headers();
    if (authorization) headers.set("authorization", authorization);
    if (cookie) headers.set("cookie", cookie);
    const state = await clerk.authenticateRequest(
      new Request(this.origin, { headers }),
      {
        acceptsToken: "session_token",
        authorizedParties: [this.origin],
        jwtKey: this.jwtKey,
      },
    );
    if (!state.isAuthenticated) return undefined;
    const identity = state.toAuth();
    const claims = identity.sessionClaims;
    if (
      !identity.userId ||
      claims.azp !== this.origin ||
      claims.sts === "pending"
    )
      return undefined;

    const key = {
      identityIssuer: claims.iss,
      identitySubject: identity.userId,
    };
    const where = { identityIssuer_identitySubject: key };
    const existing = await this.database.owner.findUnique({
      where,
      select: { id: true },
    });
    if (existing) return existing.id;

    const legacySubject = this.legacyGoogleSubject;
    if (legacySubject) {
      const legacyIdentity = {
        identityIssuer: googleIssuer,
        identitySubject: legacySubject,
      };
      const legacyOwner = await this.database.owner.findUnique({
        where: { identityIssuer_identitySubject: legacyIdentity },
        select: { id: true },
      });
      if (legacyOwner) {
        const user = await clerk.users.getUser(identity.userId);
        if (
          user.externalAccounts.some(
            (account) =>
              (account.provider === "google" ||
                account.provider === "oauth_google") &&
              account.providerUserId === legacySubject &&
              account.verification?.status === "verified",
          )
        ) {
          const linked = await this.database.$transaction(
            async (transaction) => {
              const [owner] = await transaction.owner.updateManyAndReturn({
                where: { id: legacyOwner.id, ...legacyIdentity },
                data: key,
                select: { id: true },
              });
              if (owner)
                await transaction.ownerSession.deleteMany({
                  where: { ownerId: owner.id },
                });
              return owner;
            },
          );
          if (linked) return linked.id;
        }
      }
    }

    // The unique identity pair also covers concurrent first requests.
    await this.database.owner.createMany({ data: key, skipDuplicates: true });
    const owner = await this.database.owner.findUniqueOrThrow({
      where,
      select: { id: true },
    });
    return owner.id;
  }
}
