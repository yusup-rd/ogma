import { createHash, randomUUID } from "node:crypto";
import { ConflictException, NotFoundException } from "@nestjs/common";
import {
  jobToolsSchema,
  materialSchema,
  type JobMaterial,
} from "@ogma/contracts/jobs";
import { z } from "zod";
import type { DatabaseService } from "../database/database.service";
import type { Prisma } from "../generated/database-client/client";
import { evidence } from "./job-evidence";
import { jobFitVersion } from "./job-fit";
import { jobProfile } from "./job-profile";

export const jsonObject = (value: unknown) =>
  z.record(z.string(), z.json()).parse(JSON.parse(JSON.stringify(value)));
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const stored = z.object({
  view: materialSchema,
  copyId: z.uuid(),
  sourceRevision: z.number().optional(),
  templateVersion: z.literal(1).default(1),
  document: z.unknown(),
  company: z.string(),
  role: z.string(),
  description: z.string(),
  fingerprint: z.string(),
  engine: z.string(),
});
export async function workspace(
  db: Prisma.TransactionClient,
  ownerId: string,
  id: string,
  configuration: unknown,
) {
  const job = await db.job.findUnique({
    where: { id, ownerId },
    include: {
      materials: { orderBy: { version: "desc" } },
      submissions: {
        orderBy: [
          { jobRevision: { sort: "desc", nulls: "last" } },
          { createdAt: "desc" },
        ],
        take: 1,
      },
    },
  });
  if (!job) throw new NotFoundException();
  const { company, role, description } = job;
  const posting = { company, role, description };
  const engine = hash([jobFitVersion, configuration]);
  // Existing letters and tailored drafts were saved with version 2. A
  // scoring-only change must not invalidate their source documents.
  const documentEngine = hash([2, configuration]);
  const fingerprint = hash(posting);
  const saved = job.materials.map((m) => stored.parse(m.payload));
  const resumes = await db.resume.findMany({
    where: { ownerId, archivedAt: null },
    orderBy: { id: "asc" },
  });
  const sources = new Map<string, ReturnType<typeof evidence>>();
  const candidates = resumes.map((r) => {
    const source = evidence(r.document);
    sources.set(r.id, source);
    return {
      id: r.id,
      title: r.title,
      revision: r.draftRevision,
      lines: source.lines,
    };
  });
  const active = hash(candidates);
  const history = saved.map((m) => ({
    ...m.view,
    stale:
      m.fingerprint !== fingerprint ||
      m.engine !== (m.view.kind === "match" ? engine : documentEngine) ||
      (m.sourceRevision !== undefined &&
        candidates.find((c) => c.id === m.view.source)?.revision !==
          m.sourceRevision) ||
      (m.view.kind === "match" &&
        hash(
          m.view.candidates?.map(({ id, title, revision, lines }) => ({
            id,
            title,
            revision,
            lines,
          })),
        ) !== active),
  }));
  const assessed = history.find(
    (m) => m.kind === "match" && !m.stale,
  )?.candidates;
  let profile;
  let profileRevision;
  if (
    !job.archived &&
    (!resumes.length || (assessed && !assessed.some((c) => c.recommended)))
  ) {
    const best = assessed
      ?.slice()
      .sort((a, b) => (b.fit?.score ?? 0) - (a.fit?.score ?? 0))[0];
    const base = best && sources.get(best.id);
    const combined = await jobProfile(db, ownerId, base?.document);
    if (
      combined.lines.some(
        (line) => line.trim() && !line.startsWith("Target role · "),
      )
    ) {
      sources.set("profile", combined);
      profileRevision = hash(combined.document);
      profile = {
        id: "profile",
        title: best?.title ?? role,
        revision: 1,
        lines: combined.lines,
      };
    }
  }
  const current = job.submissions[0];
  if (current) {
    const source = evidence(current.document);
    sources.set(current.id, source);
    candidates.push({
      id: current.id,
      title: "Attached · " + current.resumeTitle,
      revision: current.draftRevision,
      lines: source.lines,
    });
  }
  for (const m of saved)
    if (m.view.kind === "tailor" && m.fingerprint === fingerprint) {
      const source = evidence(m.document);
      sources.set(m.view.id, source);
      candidates.push({
        id: m.view.id,
        title: m.view.title,
        revision: m.view.version,
        lines: source.lines,
      });
    }
  const version = history[0]?.version ?? 0;
  const token = hash([
    job.revision,
    id,
    engine,
    version,
    candidates,
    posting,
    profileRevision,
  ]);
  return {
    job,
    posting,
    saved,
    sources,
    activeCount: resumes.length,
    engine,
    documentEngine,
    fingerprint,
    view: jobToolsSchema.parse({
      token,
      version,
      history,
      candidates,
      profile,
    }),
  };
}
export type Workspace = Awaited<ReturnType<typeof workspace>>;
export async function record(
  db: DatabaseService,
  w: Workspace,
  config: unknown,
  document: unknown,
  view: Omit<JobMaterial, "id" | "version" | "stale">,
) {
  const { job, engine, fingerprint, posting } = w;
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM jobs WHERE id=${job.id}::uuid FOR UPDATE`;
    const latest = await workspace(tx, job.ownerId, job.id, config);
    if (latest.view.token !== w.view.token || latest.job.archived)
      throw new ConflictException();
    const version = w.view.version + 1,
      id = randomUUID();
    const copyId = randomUUID();
    if (view.kind === "tailor") {
      await tx.resume.create({
        data: {
          id: copyId,
          ownerId: job.ownerId,
          title: view.title,
          document: jsonObject(document),
        },
      });
    }
    const material = materialSchema.parse({
      ...view,
      resumeId: view.kind === "tailor" ? copyId : undefined,
      id,
      version,
      stale: false,
    });
    await tx.jobMaterial.create({
      data: {
        id,
        jobId: job.id,
        version,
        kind: view.kind,
        payload: jsonObject({
          view: material,
          copyId,
          templateVersion: 1,
          sourceRevision: w.view.candidates
            .slice(0, w.activeCount)
            .find((c) => c.id === view.source)?.revision,
          document,
          ...posting,
          fingerprint,
          engine: view.kind === "match" ? engine : w.documentEngine,
        }),
      },
    });
    return material;
  });
}
