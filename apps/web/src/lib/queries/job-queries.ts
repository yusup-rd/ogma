import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { jobListSchema, jobToolsSchema, type Job } from "@ogma/contracts/jobs";
import { requestJobs } from "@/lib/jobs/job-api";
import { queryKeys, queryFreshness } from "./query-keys";

// Both the active CV set and Library revisions can change the evidence
// shown in the consent panel for any job.
export async function invalidateJobEvidence(client: QueryClient) {
  const queryKey = queryKeys.jobTools;
  await client.cancelQueries({ queryKey });
  await client.invalidateQueries({ queryKey });
}

export const jobToolsQuery = (id: string, revision: number) =>
  queryOptions({
    queryKey: [...queryKeys.jobTools, id, revision] as const,
    queryFn: ({ signal }) =>
      requestJobs("/" + id + "/tools", jobToolsSchema, undefined, signal),
    enabled: Boolean(id),
    staleTime: queryFreshness.history,
    gcTime: queryFreshness.documents,
  });

export const jobListQuery = (archived: boolean | "all") =>
  queryOptions({
    queryKey: queryKeys.jobList(archived),
    queryFn: ({ signal }) =>
      requestJobs(
        archived === "all" ? "?archived=all" : archived ? "?archived=true" : "",
        jobListSchema,
        undefined,
        signal,
      ),
    staleTime: queryFreshness.lists,
    // Retention is registered by createQueryClient before hydration.
  });

export async function cacheJob(client: QueryClient, job: Job) {
  await client.cancelQueries({ queryKey: queryKeys.jobs });
  for (const archived of [false, true, "all"] as const) {
    client.setQueryData<Job[]>(queryKeys.jobList(archived), (rows) => {
      if (!rows) return rows;
      const remaining = rows.filter(({ id }) => id !== job.id);
      return (
        archived === "all" || archived === job.archived
          ? [job, ...remaining]
          : remaining
      ).sort(
        (a, b) =>
          b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
      );
    });
  }
  await client.invalidateQueries({ queryKey: queryKeys.jobs });
}

export async function removeCachedJob(client: QueryClient, id: string) {
  await client.cancelQueries({ queryKey: queryKeys.jobs });
  for (const archived of [false, true, "all"] as const) {
    client.setQueryData<Job[]>(queryKeys.jobList(archived), (rows) =>
      rows?.filter((row) => row.id !== id),
    );
  }
  await client.invalidateQueries({ queryKey: queryKeys.jobs });
}
