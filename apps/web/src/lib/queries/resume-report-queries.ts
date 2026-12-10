import { uploadCheckReviewSchema } from "@ogma/contracts/resume-upload-check";
import { requestUploadCheck } from "@/lib/resumes/upload-check-api";
import { queryOptions } from "@tanstack/react-query";
import { suggestionSourceSchema } from "@ogma/contracts/resume-suggestions";
import {
  reportEnvelopeSchema,
  type ReportEnvelope,
} from "@ogma/contracts/resume-report";
import { requestResume } from "@/lib/resumes/resume-api";
import { queryKeys, queryFreshness } from "./query-keys";

export const resumeReportQuery = (id: string, format: "pdf" | "docx") =>
  queryOptions<ReportEnvelope>({
    queryKey: queryKeys.resumeReport(id, format),
    queryFn: ({ signal }) =>
      requestResume(
        `/${id}/analysis/${format}`,
        reportEnvelopeSchema,
        undefined,
        signal,
      ),
    staleTime: queryFreshness.history,
    gcTime: queryFreshness.documents,
    // Real persisted stages stay observable after client navigation. Poll only an active run.
    refetchInterval: (query) =>
      query.state.data?.latestRun?.status === "running" ? 1000 : false,
  });

export const suggestionSourceQuery = (
  id: string,
  reportId: string,
  checkId: string,
  revision: number,
) =>
  queryOptions({
    queryKey: queryKeys.suggestionSource(id, reportId, checkId, revision),
    queryFn: ({ signal }) =>
      requestResume(
        `/${id}/analysis-runs/${reportId}/suggestion-preview`,
        suggestionSourceSchema,
        { method: "POST", body: { checkId } },
        signal,
      ),
    staleTime: queryFreshness.history,
    gcTime: queryFreshness.documents,
  });

export const uploadedReviewQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.uploadedReview(id),
    queryFn: ({ signal }) =>
      requestUploadCheck(`/${id}`, uploadCheckReviewSchema, undefined, signal),
    staleTime: queryFreshness.history,
    gcTime: queryFreshness.documents,
    enabled: Boolean(id),
  });

export const uploadedReportQuery = (id: string) =>
  queryOptions<ReportEnvelope>({
    queryKey: queryKeys.uploadedReport(id),
    queryFn: ({ signal }) =>
      requestUploadCheck(
        `/${id}/analysis`,
        reportEnvelopeSchema,
        undefined,
        signal,
      ),
    staleTime: queryFreshness.history,
    gcTime: queryFreshness.documents,
    refetchInterval: (query) =>
      query.state.data?.latestRun?.status === "running" ? 1000 : false,
  });
