import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { JobsListSkeleton } from "@/components/skeletons/jobs-list-skeleton";
import { JobsOverviewSkeleton } from "@/components/skeletons/jobs-overview-skeleton";
import { Skeleton, SkeletonRegion } from "@/components/skeletons/skeleton";

const JobsLoading = () => {
  return (
    <WorkspaceShell active="jobs">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Job applications
          </h1>
          <p className="text-sm text-muted">
            Track where you applied and what happened next.
          </p>
        </div>
        <Skeleton className="h-11 w-40 rounded-lg" />
      </header>
      <SkeletonRegion label="Loading application filters…">
        <div className="flex w-full flex-col gap-1.5 sm:w-44">
          <span className="text-xs font-medium text-muted">Applied</span>
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      </SkeletonRegion>
      <JobsOverviewSkeleton />
      <section className="flex min-w-0 flex-col gap-4">
        <h2 className="min-h-11 text-lg font-semibold">Applications</h2>
        <SkeletonRegion label="Loading application search…">
          <div className="flex flex-wrap justify-between gap-3">
            <Skeleton className="h-11 w-52" />
            <Skeleton className="h-11 w-full rounded-lg sm:w-64" />
          </div>
        </SkeletonRegion>
        <JobsListSkeleton />
      </section>
    </WorkspaceShell>
  );
};
export default JobsLoading;
