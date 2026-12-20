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
export interface JobChange {
  index: number;
  before: string;
  after: string;
}
export interface Candidate {
  id: string;
  title: string;
  revision: number;
  lines: string[];
  sourceKind?: "live" | "saved";
  recommended?: boolean;
  fit?: {
    score: number;
    label: string;
    suitable: boolean;
    unassessed?: string[];
    findings: {
      quote: string;
      required: boolean;
      rating: string;
      proof: string;
      improvement: string;
    }[];
  };
}
export interface JobMaterial {
  resumeId?: string;
  copyRecovery?: true;
  id: string;
  version: number;
  kind: "letter" | "match" | "tailor";
  source: string;
  title: string;
  stale: boolean;
  text?: string;
  candidates?: Candidate[];
  totalCandidates?: number;
  changes?: JobChange[];
}
export interface JobTools {
  profile?: Candidate;
  token: string;
  version: number;
  candidates: Candidate[];
  comparisonCandidates?: Candidate[];
  history: JobMaterial[];
}
export const jobToolsSchema: z.ZodType<JobTools>;
export function comparisonLines(lines: string[]): string[];
export function jobBrief(description: string): string;
export function jobMandates(description: string): string[];
export function jobDraftBrief(
  description: string,
  history: JobMaterial[],
): string;
export function jobDocumentTitle(original: string, company: string): string;
export function jobPdfName(title: string, letter: boolean): string;
export const jobChangeSchema: z.ZodType<JobChange>;
export const materialSchema: z.ZodType<JobMaterial>;
