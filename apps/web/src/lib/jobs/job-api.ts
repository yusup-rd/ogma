import {
  jobConflictReasonSchema,
  jobSchema,
  type Job,
  type JobStatus,
  type JobConflictReason,
} from "@ogma/contracts/jobs";
import { queryKeys } from "@/lib/queries/query-keys";
import { aiIssueSchema, type AiIssue } from "@ogma/contracts/resume-report";
import { dateInputValue } from "@/lib/formatUtil";
import { z } from "zod";
import type { QueryClient } from "@tanstack/react-query";
import { ResumeRequestError } from "@/lib/resumes/resume-api";

export class JobRequestError extends ResumeRequestError {
  constructor(
    status: number,
    readonly reason?: JobConflictReason,
    readonly issue?: AiIssue,
  ) {
    super(status);
  }
}

export async function requestJobs<T>(
  path: string,
  schema: z.ZodType<T>,
  mutation?: { method: "POST" | "PATCH" | "DELETE"; body: unknown },
  signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(path.endsWith("/tools") ? 120000 : 25000);
  const response = await fetch(`/api/jobs${path}`, {
    method: mutation?.method,
    headers: mutation ? { "Content-Type": "application/json" } : undefined,
    body: mutation ? JSON.stringify(mutation.body) : undefined,
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    const parsed = z
      .object({
        reason: jobConflictReasonSchema.optional(),
        issue: aiIssueSchema.optional(),
      })
      .safeParse(await response.json().catch(() => null));
    throw new JobRequestError(
      response.status,
      parsed.success ? parsed.data.reason : undefined,
      parsed.success ? parsed.data.issue : undefined,
    );
  }
  return schema.parse(
    response.status === 204 ? undefined : await response.json(),
  );
}
export function saveJob(
  id: string,
  body: unknown,
  existing: boolean,
): Promise<Job> {
  return requestJobs(existing ? `/${id}` : "", jobSchema, {
    method: existing ? "PATCH" : "POST",
    body,
  });
}
export function deleteJob(job: Job) {
  return requestJobs(`/${job.id}`, z.void(), {
    method: "DELETE",
    body: { expectedRevision: job.revision },
  });
}
export function setJobArchived(job: Job, archived: boolean) {
  return saveJob(
    job.id,
    {
      company: job.company,
      role: job.role,
      description: job.description,
      postingUrl: job.postingUrl,
      status: job.status,
      appliedOn: job.appliedOn,
      interviewRound: job.interviewRound,
      expectedRevision: job.revision,
      archived,
    },
    true,
  );
}

export function updateJobStage(
  job: Job,
  status: JobStatus,
  interviewRound = job.interviewRound,
) {
  const appliedOn =
    status === "saved"
      ? null
      : !job.appliedOn && job.status === "saved"
        ? dateInputValue(
            Date.now(),
            Intl.DateTimeFormat().resolvedOptions().timeZone,
          )
        : job.appliedOn;
  return saveJob(
    job.id,
    {
      company: job.company,
      role: job.role,
      description: job.description,
      postingUrl: job.postingUrl,
      status,
      appliedOn,
      interviewRound:
        status === "interviewing"
          ? Math.max(1, interviewRound)
          : interviewRound,
      archived: job.archived,
      expectedRevision: job.revision,
    },
    true,
  );
}

export async function jobFailure(
  error: unknown,
  client: QueryClient,
  context: "form" | "action" = "form",
) {
  if (error instanceof ResumeRequestError) {
    if (error.status === 401) {
      await client.cancelQueries();
      client.clear();
      window.location.replace("/");
      return "Your session expired. Sign in again to continue.";
    }
    if (error.status === 409) {
      if (context === "form")
        void client.invalidateQueries({ queryKey: queryKeys.resumeLists });
      if (
        error instanceof JobRequestError &&
        error.reason === "resume_revision"
      )
        return "The selected resume changed. Select its latest saved version and try again. Your application edits are still here.";
      return context === "form"
        ? "This application or selected resume changed elsewhere. Your edits are still here. Review the latest application or the selected resume before saving again."
        : "This application changed elsewhere. Refresh the list and try again.";
    }
    if (error.status === 404)
      return context === "form"
        ? "This application or selected resume is unavailable. Close this form and refresh the list."
        : "This job is unavailable. Refresh the list and try again.";
    if (error.status === 400)
      return context === "action"
        ? "Couldn’t update this application. Open Edit to review its details, then try again."
        : "Check the company, role and posting link. Use a complete http or https link.";
  }
  return context === "form"
    ? "Couldn’t save. Your edits are still here. Try again."
    : "Couldn’t update this job. Try again.";
}
