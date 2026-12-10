const { z } = require("zod");

const jobStatusSchema = z.enum([
  "saved",
  "applied",
  "interviewing",
  "offer",
  "rejected",
  "withdrawn",
  "accepted",
  "no_response",
]);
const jobConflictReasonSchema = z.enum(["job_revision", "resume_revision"]);
const revisionSchema = z.int().positive().max(2147483646);
const jobDetailsSchema = z.object({
  company: z.string().trim().min(1).max(200),
  role: z.string().trim().min(1).max(200),
  description: z.string().trim().max(50000),
  postingUrl: z.union([
    z.literal(""),
    z
      .url()
      .max(2000)
      .refine((value) => {
        try {
          const url = new URL(value);
          return (
            ["https:", "http:"].includes(url.protocol) &&
            !url.username &&
            !url.password
          );
        } catch {
          return false;
        }
      }),
  ]),
  status: jobStatusSchema,
  appliedOn: z.iso.date().nullable().default(null),
  interviewRound: z.int().min(0).max(20).default(0),
});
const resumeAttachmentSchema = z.object({
  id: z.uuid(),
  expectedRevision: revisionSchema,
});
const createJobSchema = jobDetailsSchema.extend({
  id: z.uuid(),
  resume: resumeAttachmentSchema.optional(),
});
const updateJobSchema = jobDetailsSchema.extend({
  expectedRevision: revisionSchema,
  archived: z.boolean(),
  resume: resumeAttachmentSchema.optional(),
});
const jobProgressEventSchema = z.object({
  status: jobStatusSchema,
  interviewRound: z.int().min(0).max(20),
  occurredAt: z.iso.datetime().nullable(),
});
const deleteJobSchema = z.object({ expectedRevision: revisionSchema });
const recordSubmissionSchema = z.object({
  id: z.uuid(),
  checkpointId: z.uuid(),
  expectedRevision: revisionSchema,
});
const submissionSchema = z.object({
  id: z.uuid(),
  checkpointId: z.uuid().nullable(),
  resumeId: z.uuid().nullable().default(null),
  checkpointName: z.string(),
  resumeTitle: z.string(),
  draftRevision: revisionSchema,
  company: z.string(),
  role: z.string(),
  description: z.string(),
  postingUrl: z.string(),
  createdAt: z.iso.datetime(),
});
const jobSchema = jobDetailsSchema.extend({
  id: z.uuid(),
  revision: revisionSchema,
  archived: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  submissions: z.array(submissionSchema),
  statusHistory: z.array(jobProgressEventSchema).max(1000).default([]),
});
module.exports = {
  jobConflictReasonSchema,
  jobStatusSchema,
  jobDetailsSchema,
  createJobSchema,
  updateJobSchema,
  deleteJobSchema,
  recordSubmissionSchema,
  submissionSchema,
  jobSchema,
  jobListSchema: z.array(jobSchema),
  resumeAttachmentSchema,
  jobProgressEventSchema,
};
