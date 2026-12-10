import type { z } from "zod";

export type JobConflictReason = "job_revision" | "resume_revision";
export const jobConflictReasonSchema: z.ZodType<JobConflictReason>;
export type JobStatus =
  | "saved"
  | "applied"
  | "interviewing"
  | "offer"
  | "rejected"
  | "withdrawn"
  | "accepted"
  | "no_response";
export interface JobDetails {
  company: string;
  role: string;
  description: string;
  postingUrl: string;
  status: JobStatus;
  appliedOn: string | null;
  interviewRound: number;
}
export interface ResumeAttachment {
  id: string;
  expectedRevision: number;
}
export interface JobProgressEvent {
  status: JobStatus;
  interviewRound: number;
  occurredAt: string | null;
}
export interface JobSubmission {
  id: string;
  checkpointId: string | null;
  resumeId: string | null;
  checkpointName: string;
  resumeTitle: string;
  draftRevision: number;
  company: string;
  role: string;
  description: string;
  postingUrl: string;
  createdAt: string;
}
export interface Job extends JobDetails {
  id: string;
  revision: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  submissions: JobSubmission[];
  statusHistory: JobProgressEvent[];
}
export const jobStatusSchema: z.ZodType<JobStatus>;
export const jobDetailsSchema: z.ZodType<JobDetails>;
export const createJobSchema: z.ZodType<
  JobDetails & { id: string; resume?: ResumeAttachment }
>;
export const updateJobSchema: z.ZodType<
  JobDetails & {
    expectedRevision: number;
    archived: boolean;
    resume?: ResumeAttachment;
  }
>;
export const deleteJobSchema: z.ZodType<{ expectedRevision: number }>;
export const recordSubmissionSchema: z.ZodType<{
  id: string;
  checkpointId: string;
  expectedRevision: number;
}>;
export const submissionSchema: z.ZodType<JobSubmission>;
export const jobSchema: z.ZodType<Job>;
export const jobListSchema: z.ZodType<Job[]>;
export const resumeAttachmentSchema: z.ZodType<ResumeAttachment>;
export const jobProgressEventSchema: z.ZodType<JobProgressEvent>;
