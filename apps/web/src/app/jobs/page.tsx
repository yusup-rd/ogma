import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import { redirect } from "next/navigation";
import { jobListSchema } from "@ogma/contracts/jobs";
import { JobsWorkspace } from "@/components/jobs/jobs-workspace";
import { fetchOwnerApi } from "@/lib/owner-auth/server-api";
import { createQueryClient } from "@/lib/queries/query-client";
import { queryKeys } from "@/lib/queries/query-keys";

const JobsPage = async () => {
  const response = await fetchOwnerApi("/api/jobs?archived=all").catch(
    () => null,
  );
  if (response?.status === 401) redirect("/");
  const jobs = jobListSchema.safeParse(
    response?.ok ? await response.json().catch(() => null) : null,
  );
  const client = createQueryClient();
  if (jobs.success) client.setQueryData(queryKeys.jobList("all"), jobs.data);
  return (
    <HydrationBoundary state={dehydrate(client)}>
      <JobsWorkspace />
    </HydrationBoundary>
  );
};
export default JobsPage;
