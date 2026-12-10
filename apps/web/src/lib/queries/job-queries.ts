import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { jobListSchema, type Job } from "@ogma/contracts/jobs";
import { requestJobs } from "@/lib/jobs/job-api";
import { queryKeys, queryFreshness } from "./query-keys";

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
    // Job descriptions and historical applications are private document data.
    gcTime: queryFreshness.documents,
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
