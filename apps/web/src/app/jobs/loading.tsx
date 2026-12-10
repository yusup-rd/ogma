import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { JobsListSkeleton } from "@/components/skeletons/jobs-list-skeleton";

const JobsLoading = () => {
  return (
    <WorkspaceShell active="jobs">
      <h1 className="text-3xl font-semibold tracking-tight">Jobs</h1>
      <JobsListSkeleton />
    </WorkspaceShell>
  );
};
export default JobsLoading;
