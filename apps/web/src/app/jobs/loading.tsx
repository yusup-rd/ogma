import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { Skeleton, SkeletonRegion } from "@/components/skeletons/skeleton";

const JobsLoading = () => {
  return (
    <WorkspaceShell active="jobs" loading>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">Jobs</h1>
          <p className="text-sm text-muted">
            Compare CVs, tailor your application and create a cover letter.
          </p>
        </div>
      </header>
      <SkeletonRegion label="Loading Jobs views">
        <div className="flex gap-1 border-b border-line pb-2">
          <Skeleton className="h-11 w-50" />
          <Skeleton className="h-11 w-44" />
        </div>
      </SkeletonRegion>
      <SkeletonRegion label="Loading job details…">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5 lg:w-1/2">
            <Skeleton className="h-5 w-10" />
            <Skeleton className="h-11 rounded-lg" />
          </div>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="flex flex-col gap-4 rounded-2xl border border-line bg-paper p-5">
              <Skeleton className="h-7 w-28" />
              {["Posting link", "Company", "Role", "Job description", "CV"].map(
                (label) => (
                  <div key={label} className="flex flex-col gap-1.5">
                    <Skeleton className="h-5 w-28" />
                    <Skeleton
                      className={
                        label === "Job description"
                          ? "h-40 rounded-lg"
                          : "h-11 rounded-lg"
                      }
                    />
                    {label === "Posting link" && (
                      <Skeleton className="w-full" />
                    )}
                  </div>
                ),
              )}
            </div>
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-paper p-5">
              <Skeleton className="h-7 w-28" />
              <Skeleton />
              <Skeleton className="w-3/4" />
            </div>
          </div>
        </div>
      </SkeletonRegion>
    </WorkspaceShell>
  );
};
export default JobsLoading;
