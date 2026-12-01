import type { AiIssue } from "@ogma/contracts/resume-report";
import { z } from "zod";

export class ResumeAiError extends Error {
  constructor(readonly issue: AiIssue) {
    super(`AI request failed: ${issue.code}`);
  }
}

export function aiFailure(error: unknown): AiIssue {
  if (error instanceof ResumeAiError) return error.issue;
  if (error instanceof Error && error.name === "TimeoutError")
    return { code: "timeout" };
  if (error instanceof TypeError) return { code: "network" };
  if (error instanceof z.ZodError) return { code: "invalid-response" };
  return { code: "internal-error" };
}

export function providerFailure(
  status: number,
  body: unknown,
  retryAfter: string | null,
): AiIssue {
  // Provider error bodies can contain submitted text. Inspect only in memory;
  // return our own bounded codes and never expose or log the remote message.
  const error =
    typeof body === "object" && body !== null && "error" in body
      ? body.error
      : null;
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
      ? error.code
      : "";
  const message =
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
      ? error.message
      : "";
  const quota =
    /insufficient_quota|quota_exceeded|billing_hard_limit|credit_balance/i.test(
      code,
    ) ||
    (status === 429 &&
      /tokens per day|requests per day|daily(?: token| request)? (?:limit|quota)|insufficient credits/i.test(
        message,
      ));
  const invalidOutput =
    /json_validate_failed|failed_generation|invalid_json/i.test(code);
  const failure: AiIssue = {
    code:
      status === 401 || status === 403
        ? "authentication"
        : invalidOutput
          ? "invalid-response"
          : quota || status === 402
            ? "quota"
            : status === 429
              ? "rate-limit"
              : status === 408 || status === 504
                ? "timeout"
                : status >= 500
                  ? "provider-error"
                  : "request-rejected",
    status,
  };
  if (retryAfter && /^\d+(?:\.\d+)?$/.test(retryAfter))
    failure.retryAfterSeconds = Math.min(86400, Math.ceil(Number(retryAfter)));
  if (retryAfter && failure.retryAfterSeconds === undefined) {
    const reset = Date.parse(retryAfter);
    if (Number.isFinite(reset))
      failure.retryAfterSeconds = Math.min(
        86400,
        Math.max(0, Math.ceil((reset - Date.now()) / 1000)),
      );
  }
  return failure;
}
