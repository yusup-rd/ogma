import type { z } from "zod";
import { ResumeRequestError } from "./resume-api";

export async function requestUploadCheck<T>(
  path: string,
  schema: z.ZodType<T>,
  options?: { method: "POST"; body: unknown },
  signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(25_000);
  const response = await fetch(`/api/resume-check/uploads${path}`, {
    method: options?.method,
    headers: options ? { "Content-Type": "application/json" } : undefined,
    body: options ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new ResumeRequestError(response.status);
  return schema.parse(await response.json());
}
