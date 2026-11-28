import { queryOptions } from "@tanstack/react-query";
import { reportEnvelopeSchema } from "@ogma/contracts/resume-report";
import { requestResume } from "@/lib/resumes/resume-api";
import { queryKeys, queryFreshness } from "./query-keys";

export const resumeReportQuery = (id: string, format: "pdf" | "docx") =>
  queryOptions({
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
