import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isDeepStrictEqual } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import {
  jobDetailsSchema,
  jobSchema,
  jobProgressEventSchema,
  jobStatusSchema,
  type JobDetails,
  type JobProgressEvent,
  type ResumeAttachment,
} from "@ogma/contracts/jobs";
import { z } from "zod";
import { DatabaseService } from "../database/database.service";
import type { Prisma } from "../generated2/database-client/client";
import { snapshotApplicationResume } from "./job-resume-snapshot";

const submissionFields = {
  id: true,
  checkpointId: true,
  resumeId: true,
  checkpointName: true,
  resumeTitle: true,
  draftRevision: true,
  company: true,
  role: true,
  description: true,
  postingUrl: true,
  createdAt: true,
} as const;
const jobFields = {
  id: true,
  company: true,
  role: true,
  description: true,
  postingUrl: true,
  status: true,
  appliedOn: true,
  interviewRound: true,
  statusHistory: true,
  revision: true,
  archived: true,
  createdAt: true,
  updatedAt: true,
  submissions: {
    select: submissionFields,
    orderBy: [
      { jobRevision: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
      { id: "asc" },
    ],
  },
} satisfies Prisma.JobSelect;
type JobRow = Prisma.JobGetPayload<{ select: typeof jobFields }>;

function serializeJob(row: JobRow) {
  return jobSchema.parse({
    ...row,
    appliedOn: row.appliedOn?.toISOString().slice(0, 10) ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    submissions: row.submissions.map((submission) => ({
      ...submission,
      createdAt: submission.createdAt.toISOString(),
    })),
  });
}
function normalizedDetails(input: JobDetails) {
  return jobDetailsSchema.parse(input);
}
function progressEvent(
  details: Pick<JobDetails, "status" | "interviewRound">,
): JobProgressEvent {
  return {
    status: details.status,
    interviewRound: details.interviewRound,
    occurredAt: new Date().toISOString(),
  };
}
function progressHistory(
  row: { status: string; interviewRound: number; statusHistory: unknown },
  next: JobDetails,
) {
  const history = z.array(jobProgressEventSchema).parse(row.statusHistory);
  if (row.status === next.status && row.interviewRound === next.interviewRound)
    return history.map((entry) => ({ ...entry }));
  if (!history.length && row.status !== "saved")
    history.push({
      status: jobStatusSchema.parse(row.status),
      interviewRound: row.interviewRound,
      occurredAt: null,
    });
  if (history.length >= 999)
    throw new ConflictException(
      "This application has reached its progress history limit.",
    );
  history.push(progressEvent(next));
  return history.map((entry) => ({ ...entry }));
}
function persistedDetails(details: JobDetails) {
  return {
    ...details,
    appliedOn: details.appliedOn
      ? new Date(`${details.appliedOn}T00:00:00.000Z`)
      : null,
  };
}

@Injectable()
export class JobsService {
  constructor(private readonly database: DatabaseService) {}

  async list(ownerId: string, archived: boolean | "all") {
    // Prisma can read included relations with separate statements. Keep their
    // committed snapshot aligned with the parent revision returned to clients.
    const rows = await this.database.$transaction(
      (transaction) =>
        transaction.job.findMany({
          where: { ownerId, ...(archived === "all" ? {} : { archived }) },
          select: jobFields,
          orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        }),
      { isolationLevel: "RepeatableRead" },
    );
    return rows.map(serializeJob);
  }

  async create(
    ownerId: string,
    id: string,
    input: JobDetails,
    resume?: ResumeAttachment,
  ) {
    const details = normalizedDetails(input);
    const creationFingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          ...details,
          resumeId: resume?.id ?? null,
          resumeRevision: resume?.expectedRevision ?? null,
        }),
      )
      .digest("hex");
    return this.database.$transaction(async (transaction) => {
      const created = await transaction.job.createMany({
        data: {
          id,
          ownerId,
          creationFingerprint,
          ...persistedDetails(details),
          statusHistory:
            details.status === "saved" ? [] : [{ ...progressEvent(details) }],
        },
        skipDuplicates: true,
      });
      const row = await transaction.job.findUnique({
        where: { id, ownerId },
        select: { ...jobFields, creationFingerprint: true },
      });
      if (!row) throw new ConflictException("This job ID is unavailable.");
      if (!created.count) {
        const matches = row.creationFingerprint
          ? row.creationFingerprint === creationFingerprint
          : !(
              row.company !== details.company ||
              row.role !== details.role ||
              row.description !== details.description ||
              row.postingUrl !== details.postingUrl ||
              row.status !== details.status ||
              (row.appliedOn?.toISOString().slice(0, 10) ?? null) !==
                details.appliedOn ||
              row.interviewRound !== details.interviewRound ||
              Boolean(resume) !== Boolean(row.submissions[0]) ||
              (resume &&
                (row.submissions[0]?.resumeId !== resume.id ||
                  row.submissions[0]?.draftRevision !==
                    resume.expectedRevision))
            );
        if (!matches)
          throw new ConflictException(
            "This application was already saved. Refresh before editing it.",
          );
        return serializeJob(row);
      }
      if (resume)
        await transaction.jobSubmission.create({
          data: {
            id: randomUUID(),
            jobId: id,
            jobRevision: 1,
            company: details.company,
            role: details.role,
            description: details.description,
            postingUrl: details.postingUrl,
            ...(await snapshotApplicationResume(transaction, ownerId, resume)),
          },
        });
      return serializeJob(
        await transaction.job.findUniqueOrThrow({
          where: { id, ownerId },
          select: jobFields,
        }),
      );
    });
  }

  async update(
    ownerId: string,
    id: string,
    expectedRevision: number,
    input: JobDetails,
    archived: boolean,
    resume?: ResumeAttachment,
  ) {
    const details = normalizedDetails(input);
    return this.database.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<
        { id: string }[]
      >`SELECT id FROM jobs WHERE id = ${id}::uuid AND owner_id = ${ownerId}::uuid FOR UPDATE`;
      if (!locked.length)
        throw new ConflictException({
          message: "This application changed elsewhere. Refresh before saving.",
          reason: "job_revision",
        });
      const row = await transaction.job.findUnique({ where: { id, ownerId } });
      if (!row || row.revision !== expectedRevision)
        throw new ConflictException({
          message: "This application changed elsewhere. Refresh before saving.",
          reason: "job_revision",
        });
      if (
        row.archived &&
        (archived ||
          resume ||
          !isDeepStrictEqual(
            details,
            normalizedDetails({
              ...row,
              status: jobStatusSchema.parse(row.status),
              appliedOn: row.appliedOn?.toISOString().slice(0, 10) ?? null,
            }),
          ))
      )
        throw new ConflictException(
          "Restore this application before editing it.",
        );
      if (resume)
        await transaction.jobSubmission.create({
          data: {
            id: randomUUID(),
            jobId: id,
            jobRevision: row.revision + 1,
            company: details.company,
            role: details.role,
            description: details.description,
            postingUrl: details.postingUrl,
            ...(await snapshotApplicationResume(transaction, ownerId, resume)),
          },
        });
      return serializeJob(
        await transaction.job.update({
          where: { id, ownerId },
          data: {
            ...persistedDetails(details),
            archived,
            revision: { increment: 1 },
            statusHistory: progressHistory(row, details),
          },
          select: jobFields,
        }),
      );
    });
  }

  async deleteArchived(ownerId: string, id: string, expectedRevision: number) {
    const deleted = await this.database.job.deleteMany({
      where: { id, ownerId, archived: true, revision: expectedRevision },
    });
    if (
      !deleted.count &&
      (await this.database.job.findUnique({
        where: { id, ownerId },
        select: { id: true },
      }))
    )
      throw new ConflictException(
        "Archive this application and refresh before deleting it.",
      );
  }

  async recordSubmission(
    ownerId: string,
    jobId: string,
    id: string,
    checkpointId: string,
    expectedRevision: number,
  ) {
    // Retain the older checkpoint endpoint and records for existing clients.
    return this.database.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<
        { id: string }[]
      >`SELECT id FROM jobs WHERE id = ${jobId}::uuid AND owner_id = ${ownerId}::uuid FOR UPDATE`;
      if (!locked.length) throw new NotFoundException("Job not found.");
      const previous = await transaction.jobSubmission.findUnique({
        where: { id, jobId, job: { ownerId } },
        select: { id: true, checkpointOriginId: true, checkpointId: true },
      });
      if (previous) {
        if (
          (previous.checkpointOriginId ?? previous.checkpointId) !==
          checkpointId
        )
          throw new ConflictException(
            "This submission ID was already used for another checkpoint.",
          );
        return serializeJob(
          await transaction.job.findUniqueOrThrow({
            where: { id: jobId, ownerId },
            select: jobFields,
          }),
        );
      }
      const job = await transaction.job.findUnique({
        where: { id: jobId, ownerId },
      });
      if (!job) throw new NotFoundException("Job not found.");
      if (job.archived || job.revision !== expectedRevision)
        throw new ConflictException({
          message: "This application changed elsewhere. Refresh before saving.",
          reason: "job_revision",
        });
      const checkpoint = await transaction.resumeCheckpoint.findUnique({
        where: { id: checkpointId, resume: { ownerId } },
      });
      if (!checkpoint) throw new NotFoundException("Checkpoint not found.");
      if (checkpoint.document === null || checkpoint.resolved === null)
        throw new ConflictException("This checkpoint is unavailable.");
      await transaction.jobSubmission.createMany({
        data: {
          id,
          jobId,
          jobRevision: job.revision + 1,
          checkpointId,
          checkpointOriginId: checkpointId,
          resumeId: checkpoint.resumeId,
          checkpointName: checkpoint.name,
          resumeTitle: checkpoint.resumeTitle,
          draftRevision: checkpoint.draftRevision,
          document: checkpoint.document,
          resolved: checkpoint.resolved,
          layoutVersion: checkpoint.layoutVersion,
          company: job.company,
          role: job.role,
          description: job.description,
          postingUrl: job.postingUrl,
        },
        skipDuplicates: true,
      });
      if (
        !(await transaction.jobSubmission.findUnique({
          where: { id, jobId, job: { ownerId } },
          select: { id: true },
        }))
      )
        throw new ConflictException("This sent-record ID is unavailable.");
      const next = normalizedDetails({
        ...job,
        appliedOn: job.appliedOn?.toISOString().slice(0, 10) ?? null,
        status:
          job.status === "saved"
            ? "applied"
            : jobStatusSchema.parse(job.status),
      });
      return serializeJob(
        await transaction.job.update({
          where: { id: jobId, ownerId },
          data: {
            status: next.status,
            revision: { increment: 1 },
            statusHistory: progressHistory(job, next),
          },
          select: jobFields,
        }),
      );
    });
  }

  async submission(ownerId: string, jobId: string, id: string) {
    const row = await this.database.jobSubmission.findUnique({
      where: { id, jobId, job: { ownerId } },
    });
    if (!row) throw new NotFoundException("Saved resume not found.");
    return row;
  }
}
