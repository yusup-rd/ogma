import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ResumeCheckWorkspace } from "@/components/resume-check/resume-check-workspace";
import { fetchOwnerApi } from "@/lib/owner-auth/server-api";
import { createQueryClient } from "@/lib/queries/query-client";
import { queryKeys } from "@/lib/queries/query-keys";
import { resumeListSchema } from "@/lib/resumes/resume-api";

const ResumeCheckPage = async () => {
  await connection();
  const response = await fetchOwnerApi("/api/resumes").catch(() => null);
  if (response?.status === 401) redirect("/");
  const resumes = resumeListSchema.safeParse(
    response?.ok ? await response.json().catch(() => null) : null,
  );
  const client = createQueryClient();
  if (resumes.success)
    client.setQueryData(queryKeys.resumeList(false), resumes.data);
  return (
    <HydrationBoundary state={dehydrate(client)}>
      <ResumeCheckWorkspace />
    </HydrationBoundary>
  );
};

export default ResumeCheckPage;
