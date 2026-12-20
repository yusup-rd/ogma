import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { URL } from "node:url";
import { ConfigService } from "@nestjs/config";
import { OwnerAuthGuard } from "../dist/owner-auth/owner-auth.guard.js";
import { OwnerAuthService } from "../dist/owner-auth/owner-auth.service.js";

const origin = "http://localhost:3000";
const issuer = "https://synthetic.clerk.accounts.dev";
const legacyIssuer = "https://accounts.google.com";
const sessionCookie = (token) =>
  `__session=${token}; __client_uat=1; __clerk_db_jwt=synthetic`;
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

function session(userId, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({
    alg: "RS256",
    typ: "JWT",
    kid: "owner-test",
    cat: "cl_B7d4PD111AAA",
  });
  const claims = encode({
    iss: issuer,
    sub: userId,
    azp: origin,
    sid: "sess_test",
    v: 2,
    sts: "active",
    iat: now,
    nbf: now - 1,
    exp: now + 60,
    ...overrides,
  });
  const token = `${header}.${claims}`;
  return `${token}.${sign("RSA-SHA256", Buffer.from(token), privateKey).toString("base64url")}`;
}

function fixture(legacy = false) {
  const keyOf = ({ identityIssuer, identitySubject }) =>
    `${identityIssuer}/${identitySubject}`;
  const old = {
    id: "original-workspace",
    identityIssuer: legacyIssuer,
    identitySubject: "google-subject",
  };
  const rows = new Map(legacy ? [[keyOf(old), old]] : []);
  const sessionsRevoked = [];
  const database = {
    owner: {
      async findUnique({ where }) {
        return rows.get(keyOf(where.identityIssuer_identitySubject)) ?? null;
      },
      async findUniqueOrThrow(args) {
        const owner = await this.findUnique(args);
        assert.ok(owner);
        return owner;
      },
      async createMany({ data }) {
        const key = keyOf(data);
        if (!rows.has(key))
          rows.set(key, { ...data, id: `workspace-${rows.size}` });
      },
      async updateManyAndReturn({ where, data }) {
        const key = keyOf(where);
        const owner = rows.get(key);
        if (!owner || where.id !== owner.id) return [];
        rows.delete(key);
        const updated = { ...owner, ...data };
        rows.set(keyOf(updated), updated);
        return [updated];
      },
    },
    ownerSession: {
      async deleteMany({ where }) {
        sessionsRevoked.push(where.ownerId);
      },
    },
    async $transaction(action) {
      return action(database);
    },
  };
  const auth = new OwnerAuthService(
    new ConfigService({
      OGMA_PUBLIC_ORIGIN: origin,
      CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from(`${new URL(issuer).hostname}$`).toString("base64")}`,
      CLERK_SECRET_KEY: "sk_test_synthetic",
      CLERK_JWT_KEY: publicKey.export({ type: "spki", format: "pem" }),
      CLERK_LEGACY_GOOGLE_SUBJECT: legacy ? old.identitySubject : undefined,
    }),
    database,
  );
  return { auth, rows, sessionsRevoked };
}

test("Clerk provisions a workspace per verified subject and rejects unusable sessions", async () => {
  const { auth, rows } = fixture();
  const browser = (token) => ({ headers: { cookie: sessionCookie(token) } });
  const first = await auth.findOwnerId(browser(session("user_first")));
  assert.ok(first);
  assert.equal(await auth.findOwnerId(browser(session("user_first"))), first);
  assert.equal(
    await auth.findOwnerId({
      headers: { authorization: `Bearer ${session("user_first")}` },
    }),
    first,
  );
  const second = await auth.findOwnerId(browser(session("user_second")));
  assert.ok(second);
  assert.notEqual(first, second);
  assert.equal(
    await auth.findOwnerId(
      browser(session("user_other", { azp: "https://wrong.test" })),
    ),
    undefined,
  );
  assert.equal(
    await auth.findOwnerId(browser(session("user_other", { sts: "pending" }))),
    undefined,
  );
  assert.equal(
    await auth.findOwnerId(browser(session("user_other", { exp: 1 }))),
    undefined,
  );
  assert.equal(
    await auth.findOwnerId({ headers: { cookie: "ogma-session=old-cookie" } }),
    undefined,
  );
  assert.equal(rows.size, 2);
});

test("Clerk links only the verified original Google subject and revokes old sessions", async (t) => {
  const { auth, rows, sessionsRevoked } = fixture(true);
  t.mock.method(auth.clerk.users, "getUser", async (id) => ({
    externalAccounts: [
      {
        provider: "google",
        providerUserId: "google-subject",
        verification: {
          status: id === "user_owner" ? "verified" : "unverified",
        },
      },
    ],
  }));
  const browser = (userId) => ({
    headers: { cookie: sessionCookie(session(userId)) },
  });
  assert.notEqual(
    await auth.findOwnerId(browser("user_other")),
    "original-workspace",
  );
  assert.equal(
    await auth.findOwnerId(browser("user_owner")),
    "original-workspace",
  );
  assert.equal(
    await auth.findOwnerId(browser("user_owner")),
    "original-workspace",
  );
  assert.equal(rows.size, 2);
  assert.deepEqual(sessionsRevoked, ["original-workspace"]);
});

test("authenticated mutations require the configured browser origin", async () => {
  const { auth } = fixture();
  const guard = new OwnerAuthGuard({ get: () => false }, auth);
  const token = session("user_first");
  const request = {
    method: "POST",
    headers: { cookie: sessionCookie(token) },
    get: () => "https://wrong.test",
  };
  const context = {
    getHandler: () => undefined,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({ setHeader() {} }),
    }),
  };
  await assert.rejects(
    guard.canActivate(context),
    (error) => error.getStatus() === 403,
  );
  request.get = () => origin;
  assert.equal(await guard.canActivate(context), true);
  assert.ok(request.ownerId);
});
