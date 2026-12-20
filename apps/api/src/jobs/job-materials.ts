import { createHash, randomUUID } from "node:crypto";
import { ConflictException, NotFoundException } from "@nestjs/common";
import {
  jobToolsSchema,
  jobDocumentTitle,
  materialSchema,
  type Candidate,
  type JobMaterial,
} from "@ogma/contracts/jobs";
import { resumeDocumentSchema } from "@ogma/contracts/resume-workspace";
import { z } from "zod";
import type { DatabaseService } from "../database/database.service";
import { lockEvidenceWrites } from "../database/evidence-write-lock";
import type { Prisma, Resume } from "../generated2/database-client/client";
import { evidence } from "./job-evidence";
import { jobFitVersion } from "./job-fit";
import { jobProfile, profileRows } from "./job-profile";

export const jsonObject = (value: unknown) =>
  z.record(z.string(), z.json()).parse(JSON.parse(JSON.stringify(value)));
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const resumeSnapshot = z.object({
  id: z.uuid(),
  revision: z.number(),
  createdAt: z.iso.datetime(),
  fingerprint: z.string(),
});
const stored = z.object({
  view: materialSchema,
  copyId: z.uuid(),
  copyCreationId: z.uuid().optional(),
  sourceRevision: z.number().optional(),
  sourceSnapshot: resumeSnapshot.optional(),
  profileInputs: z
    .object({
      base: resumeSnapshot.optional(),
      rowsFingerprint: z.string(),
    })
    .optional(),
  templateVersion: z.literal(1).default(1),
  document: z.unknown(),
  company: z.string(),
  role: z.string(),
  description: z.string(),
  fingerprint: z.string(),
  activeFingerprint: z.string().optional(),
  comparisonEligibility: z.string().optional(),
  engine: z.string(),
});

const snapshotResume = ({
  id,
  draftRevision,
  createdAt,
  document,
}: Pick<Resume, "id" | "draftRevision" | "createdAt" | "document">) => ({
  id,
  revision: draftRevision,
  createdAt: createdAt.toISOString(),
  fingerprint: hash(document),
});

async function hasCurrentSource(
  material: z.infer<typeof stored>,
  current: z.infer<typeof resumeSnapshot> | undefined,
  rowsForBase: (id?: string) => ReturnType<typeof profileRows>,
) {
  const { profileInputs, sourceRevision, sourceSnapshot } = material;
  const expected = profileInputs?.base ?? sourceSnapshot;
  if (expected) {
    if (
      current?.id !== expected.id ||
      current.revision !== expected.revision ||
      current.createdAt !== expected.createdAt ||
      current.fingerprint !== expected.fingerprint
    )
      return false;
  } else if (sourceRevision !== undefined) {
    // Older CV-based materials lack enough provenance to verify freshness.
    return false;
  }
  if (material.view.source !== "profile") return true;
  return (
    !!profileInputs &&
    hash(await rowsForBase(profileInputs.base?.id)) ===
      profileInputs.rowsFingerprint
  );
}

async function lockLibraryEvidence(tx: Prisma.TransactionClient) {
  // Profile selection can change when a row is inserted or becomes eligible.
  await tx.$executeRaw`LOCK TABLE library_entries, library_entry_revisions IN SHARE MODE`;
}

export async function assertCurrentMaterialSource(
  tx: Prisma.TransactionClient,
  ownerId: string,
  material: z.infer<typeof stored>,
  saved: readonly z.infer<typeof stored>[],
) {
  // Saved tailored CVs are independent snapshots. Letters inherit their source's freshness.
  const letters = new Map(
    saved.filter((m) => m.view.kind === "letter").map((m) => [m.view.id, m]),
  );
  const chain = [material];
  for (let current = material; ;) {
    const prior = letters.get(current.view.source);
    if (!prior || prior.view.version >= current.view.version) break;
    chain.push(prior);
    current = prior;
  }
  const inputs = chain.map((m) => ({
    material: m,
    baseId: (m.profileInputs?.base ?? m.sourceSnapshot)?.id,
  }));
  const baseIds = inputs.flatMap(({ baseId }) => (baseId ? [baseId] : []));
  const usesLibrary = chain.some((m) => m.view.source === "profile");
  if (baseIds.length)
    await lockEvidenceWrites(tx, ownerId, "resumes", "exclusive");
  if (usesLibrary)
    await lockEvidenceWrites(tx, ownerId, "library", "exclusive");
  // Row locks also block writers from releases that predate the advisory locks.
  if (baseIds.length)
    await tx.$queryRaw`
      SELECT id FROM resumes
      WHERE owner_id = ${ownerId}::uuid AND id = ANY(${baseIds}::uuid[])
      ORDER BY id FOR SHARE
    `;
  if (usesLibrary) await lockLibraryEvidence(tx);
  for (const { material, baseId } of inputs) {
    const resume = baseId
      ? await tx.resume.findUnique({
          where: { id: baseId, ownerId, archivedAt: null },
          select: {
            id: true,
            draftRevision: true,
            createdAt: true,
            document: true,
          },
        })
      : undefined;
    const current = resume ? snapshotResume(resume) : undefined;
    if (
      !(await hasCurrentSource(material, current, () =>
        profileRows(
          tx,
          ownerId,
          resume ? resumeDocumentSchema.parse(resume.document) : undefined,
        ),
      ))
    )
      throw new ConflictException();
  }
}

async function lockJobForMaterialWrite(
  tx: Prisma.TransactionClient,
  job: { id: string; ownerId: string },
) {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM jobs
    WHERE id = ${job.id}::uuid AND owner_id = ${job.ownerId}::uuid FOR UPDATE
  `;
  if (!locked.length) throw new ConflictException();
}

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
  const current = job.submissions[0];
  const reservedSourceIds = new Set(
    saved
      .filter(
        (m) =>
          m.view.kind === "letter" ||
          (m.view.kind === "tailor" && m.fingerprint === fingerprint),
      )
      .map((m) => m.view.id),
  );
  if (current) reservedSourceIds.add(current.id);
  const resumes = await db.resume.findMany({
    where: { ownerId, archivedAt: null },
    orderBy: { id: "asc" },
  });
  const sources = new Map<string, ReturnType<typeof evidence>>();
  const comparisonCandidates = resumes.map((r) => {
    const source = evidence(r.document);
    sources.set(r.id, source);
    return {
      id: r.id,
      title: r.title,
      revision: r.draftRevision,
      lines: source.lines,
    };
  });
  const candidates = comparisonCandidates
    .filter((candidate) => !reservedSourceIds.has(candidate.id))
    .map<Candidate>((candidate) => ({
      ...candidate,
      sourceKind: "live",
    }));
  const activeCount = candidates.length;
  const active = hash(comparisonCandidates);
  const comparisonEligibility = hash(
    comparisonCandidates
      .filter((candidate) => reservedSourceIds.has(candidate.id))
      .map((candidate) => candidate.id),
  );
  const activeSnapshots = resumes.map((r) => ({
    ...snapshotResume(r),
    title: r.title,
  }));
  const activeDocuments = new Map(resumes.map((r) => [r.id, r.document]));
  const activeById = new Map(activeSnapshots.map((s) => [s.id, s]));
  const copyIdentities = new Map(resumes.map((r) => [r.id, r.creationId]));
  const absentCopyIds = saved.flatMap((m) => {
    const copyId = m.view.resumeId ?? m.copyId;
    return m.view.kind === "tailor" && !copyIdentities.has(copyId)
      ? [copyId]
      : [];
  });
  if (absentCopyIds.length) {
    const copies = await db.resume.findMany({
      where: { ownerId, id: { in: absentCopyIds }, archivedAt: { not: null } },
      select: { id: true, creationId: true },
    });
    for (const copy of copies) copyIdentities.set(copy.id, copy.creationId);
  }
  const libraryRows = new Map<
    string | undefined,
    ReturnType<typeof profileRows>
  >();
  const rowsForBase = (id?: string) => {
    let rows = libraryRows.get(id);
    if (!rows) {
      const base = id ? activeDocuments.get(id) : undefined;
      rows = profileRows(
        db,
        ownerId,
        base ? resumeDocumentSchema.parse(base) : undefined,
      );
      libraryRows.set(id, rows);
    }
    return rows;
  };
  const historyById = new Map<string, JobMaterial>();
  for (const m of saved.toReversed()) {
    const prior = historyById.get(m.view.source);
    const baseId = (m.profileInputs?.base ?? m.sourceSnapshot)?.id;
    const stale =
      m.fingerprint !== fingerprint ||
      m.engine !== (m.view.kind === "match" ? engine : documentEngine) ||
      !(await hasCurrentSource(
        m,
        baseId ? activeById.get(baseId) : undefined,
        rowsForBase,
      )) ||
      (prior?.kind === "letter" && prior.stale) ||
      (m.view.kind === "match" &&
        (m.comparisonEligibility ?? hash([])) !== comparisonEligibility) ||
      (m.view.kind === "match" &&
        (m.activeFingerprint ??
          hash(
            m.view.candidates?.map(({ id, title, revision, lines }) => ({
              id,
              title,
              revision,
              lines,
            })),
          )) !== active);
    const copy = copyIdentities.get(m.view.resumeId ?? m.copyId);
    historyById.set(m.view.id, {
      ...m.view,
      stale,
      copyRecovery:
        m.view.kind === "tailor" &&
        (copy || m.view.resumeId) &&
        (!copy || copy !== m.copyCreationId)
          ? true
          : undefined,
    });
  }
  const history = Array.from(historyById.values()).reverse();
  const assessed = history.find(
    (m) => m.kind === "match" && !m.stale,
  )?.candidates;
  let profile;
  let profileRevision;
  let profileSnapshot;
  if (
    !job.archived &&
    (!activeCount || (assessed && !assessed.some((c) => c.recommended)))
  ) {
    const best = assessed
      ?.slice()
      .sort((a, b) => (b.fit?.score ?? 0) - (a.fit?.score ?? 0))[0];
    const base = best && sources.get(best.id);
    const rows = await rowsForBase(best?.id);
    profileSnapshot = {
      base: base?.document,
      baseSnapshot: best && activeById.get(best.id),
      rows,
    };
    const combined = await jobProfile(db, rows, base?.document);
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
  if (current) {
    const source = evidence(current.document);
    sources.set(current.id, source);
    candidates.push({
      id: current.id,
      title: "Attached · " + current.resumeTitle,
      revision: current.draftRevision,
      lines: source.lines,
      sourceKind: "saved",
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
        sourceKind: "saved",
      });
    }
  const version = history[0]?.version ?? 0;
  const storedSourceToken = hash([
    job.revision,
    job.creationId,
    id,
    engine,
    version,
    candidates,
    posting,
    activeSnapshots,
  ]);
  const token =
    storedSourceToken +
    "." +
    hash([profileRevision, profile ? profileSnapshot?.rows : undefined]);
  return {
    job,
    posting,
    saved,
    sources,
    comparisonCandidates,
    comparisonEligibility,
    activeSnapshots,
    reservedSourceIds,
    storedSourceToken,
    profileSnapshot,
    engine,
    documentEngine,
    fingerprint,
    view: jobToolsSchema.parse({
      token,
      version,
      history,
      candidates,
      comparisonCandidates,
      profile,
    }),
  };
}
export type Workspace = Awaited<ReturnType<typeof workspace>>;

export function assertCurrentLetterSource(
  view: Workspace["view"],
  source?: string,
) {
  if (
    view.history.some((m) => m.id === source && m.kind === "letter" && m.stale)
  )
    throw new ConflictException();
}

export async function attachTailoredResume(
  db: DatabaseService,
  w: Workspace,
  source: string,
  token: string,
  attemptId: string,
) {
  const { job, view, saved, posting } = w;
  return db.$transaction(
    async (tx) => {
      const acknowledge = async () => {
        const previous = await tx.jobSubmission.findUnique({
          where: {
            jobId_attemptId: { jobId: job.id, attemptId },
            job: { ownerId: job.ownerId, creationId: job.creationId },
          },
          select: { id: true, materialOriginId: true },
        });
        if (!previous) return;
        if (previous.materialOriginId !== source) throw new ConflictException();
        return { id: previous.id };
      };
      const acknowledged = await acknowledge();
      if (acknowledged) return acknowledged;
      const material = saved.find(
        (m) => m.view.id === source && m.view.kind === "tailor",
      );
      if (
        job.archived ||
        token !== view.token ||
        !material ||
        !view.history.some((m) => m.id === source && !m.stale)
      )
        throw new ConflictException();
      const updated = await tx.job.updateMany({
        where: {
          id: job.id,
          ownerId: job.ownerId,
          revision: job.revision,
          creationId: job.creationId,
          archived: false,
        },
        data: { revision: { increment: 1 } },
      });
      if (!updated.count) {
        const committed = await acknowledge();
        if (committed) return committed;
        throw new ConflictException();
      }
      await assertCurrentMaterialSource(tx, job.ownerId, material, saved);
      const cv = evidence(material.document);
      const title = jobDocumentTitle(material.view.title, job.company);
      return tx.jobSubmission.create({
        data: {
          id: randomUUID(),
          jobId: job.id,
          jobRevision: job.revision + 1,
          materialOriginId: source,
          attemptId,
          checkpointName: title,
          resumeTitle: title,
          draftRevision: material.view.version,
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

export async function copyTailoredResume(
  tx: Prisma.TransactionClient,
  job: Workspace["job"],
  materialId: string,
  recover: boolean,
) {
  await lockJobForMaterialWrite(tx, job);
  const current = await tx.job.findUnique({
    where: {
      id: job.id,
      ownerId: job.ownerId,
      revision: job.revision,
      creationId: job.creationId,
      archived: false,
    },
    select: {
      materials: {
        where: { id: materialId, kind: "tailor" },
        select: { payload: true },
      },
    },
  });
  const payload = current?.materials[0]?.payload;
  if (!payload) throw new ConflictException();
  const material = stored.parse(payload);
  const linkedId = material.view.resumeId ?? material.copyId;
  await lockEvidenceWrites(tx, job.ownerId, "resumes");
  const [copy] = await tx.$queryRaw<{ creationId: string }[]>`
    SELECT creation_id AS "creationId" FROM resumes
    WHERE id = ${linkedId}::uuid AND owner_id = ${job.ownerId}::uuid FOR SHARE
  `;
  if (copy?.creationId && copy.creationId === material.copyCreationId)
    return { id: linkedId };
  if (!recover && (copy || material.view.resumeId))
    throw new ConflictException();
  const id = recover ? randomUUID() : linkedId;
  const created = await tx.resume.create({
    data: {
      id,
      ownerId: job.ownerId,
      title: material.view.title.slice(0, 80),
      document: jsonObject(material.document),
    },
    select: { creationId: true },
  });
  await tx.jobMaterial.update({
    where: { id: materialId },
    data: {
      payload: jsonObject({
        ...jsonObject(payload),
        view: recover ? { ...material.view, resumeId: id } : material.view,
        copyId: id,
        copyCreationId: created.creationId,
      }),
    },
  });
  return { id };
}

export async function record(
  db: DatabaseService,
  w: Workspace,
  config: unknown,
  document: unknown,
  view: Omit<JobMaterial, "id" | "version" | "stale">,
) {
  const { job, engine, fingerprint, posting } = w;
  return db.$transaction(
    async (tx) => {
      await lockJobForMaterialWrite(tx, job);
      // Material versions and submission IDs identify immutable snapshots.
      // Client-assigned CV and Library IDs can be reused after deletion.
      const latest = await tx.job.findUnique({
        where: { id: job.id, ownerId: job.ownerId },
        select: {
          revision: true,
          creationId: true,
          archived: true,
          materials: {
            orderBy: { version: "desc" },
            take: 1,
            select: { version: true },
          },
          submissions: {
            orderBy: [
              { jobRevision: { sort: "desc", nulls: "last" } },
              { createdAt: "desc" },
            ],
            take: 1,
            select: { id: true },
          },
        },
      });
      if (
        !latest ||
        latest.archived ||
        latest.revision !== job.revision ||
        latest.creationId !== job.creationId ||
        (latest.materials[0]?.version ?? 0) !== w.view.version ||
        latest.submissions[0]?.id !== job.submissions[0]?.id ||
        hash([jobFitVersion, config]) !== engine
      )
        throw new ConflictException();
      const profileSnapshot =
        view.source === "profile" ? w.profileSnapshot : undefined;
      await lockEvidenceWrites(tx, job.ownerId, "resumes", "exclusive");
      if (profileSnapshot)
        await lockEvidenceWrites(tx, job.ownerId, "library", "exclusive");
      // Recording checks the entire active set, including inserts and restores.
      // Take the write-compatible mode up front when approval creates a CV.
      if (view.kind === "tailor")
        await tx.$executeRaw`LOCK TABLE resumes IN SHARE ROW EXCLUSIVE MODE`;
      else await tx.$executeRaw`LOCK TABLE resumes IN SHARE MODE`;
      if (profileSnapshot) await lockLibraryEvidence(tx);
      const active = await tx.resume.findMany({
        where: { ownerId: job.ownerId, archivedAt: null },
        orderBy: { id: "asc" },
        select: {
          id: true,
          title: true,
          draftRevision: true,
          createdAt: true,
          document: true,
        },
      });
      if (
        active.length !== w.activeSnapshots.length ||
        active.some((r, i) => {
          const snapshot = w.activeSnapshots[i];
          return (
            r.id !== snapshot.id ||
            r.title !== snapshot.title ||
            r.draftRevision !== snapshot.revision ||
            r.createdAt.toISOString() !== snapshot.createdAt ||
            hash(r.document) !== snapshot.fingerprint
          );
        })
      )
        throw new ConflictException();
      if (
        profileSnapshot &&
        hash(await profileRows(tx, job.ownerId, profileSnapshot.base)) !==
          hash(profileSnapshot.rows)
      )
        throw new ConflictException();
      const version = w.view.version + 1,
        id = randomUUID();
      const copyId = randomUUID();
      let copyCreationId: string | undefined;
      const sourceLetter = w.saved.find(
        (m) => m.view.kind === "letter" && m.view.id === view.source,
      );
      if (sourceLetter && (view.kind === "letter" || view.kind === "tailor")) {
        assertCurrentLetterSource(w.view, sourceLetter.view.id);
        await assertCurrentMaterialSource(
          tx,
          job.ownerId,
          sourceLetter,
          w.saved,
        );
      }
      if (view.kind === "tailor") {
        const copy = await tx.resume.create({
          data: {
            id: copyId,
            ownerId: job.ownerId,
            title: view.title,
            document: jsonObject(document),
          },
          select: { creationId: true },
        });
        copyCreationId = copy.creationId;
      }
      const material = materialSchema.parse({
        ...view,
        resumeId: view.kind === "tailor" ? copyId : undefined,
        id,
        version,
        stale: false,
      });
      // These snapshots take precedence over a live CV with the same ID.
      const sourceSnapshot = w.reservedSourceIds.has(view.source)
        ? undefined
        : w.activeSnapshots.find((s) => s.id === view.source);
      await tx.jobMaterial.create({
        data: {
          id,
          jobId: job.id,
          version,
          kind: view.kind,
          payload: jsonObject({
            view: material,
            activeFingerprint: view.totalCandidates
              ? hash(w.comparisonCandidates)
              : undefined,
            comparisonEligibility:
              view.kind === "match" ? w.comparisonEligibility : undefined,
            copyId,
            copyCreationId,
            templateVersion: 1,
            sourceRevision: sourceSnapshot?.revision,
            sourceSnapshot,
            profileInputs: profileSnapshot && {
              base: profileSnapshot.baseSnapshot,
              rowsFingerprint: hash(profileSnapshot.rows),
            },
            document,
            ...posting,
            fingerprint,
            engine: view.kind === "match" ? engine : w.documentEngine,
          }),
        },
      });
      return material;
    },
    { isolationLevel: "ReadCommitted" },
  );
}
