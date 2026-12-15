import { Skeleton, SkeletonRegion } from "./skeleton";

export const JobsListSkeleton = () => {
  return (
    <SkeletonRegion
      label="Loading applications…"
      className="overflow-hidden rounded-2xl border border-line bg-paper"
    >
      {[0, 1, 2, 3].map((index) => (
        <div
          key={index}
          aria-hidden="true"
          className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2 last:border-0"
        >
          <div className="flex w-full min-w-0 flex-col gap-0.5 sm:w-auto sm:flex-1">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
          <div className="flex w-full shrink-0 items-center gap-1 sm:w-auto">
            <Skeleton className="h-11 min-w-0 flex-1 rounded-lg sm:w-44 sm:flex-none" />
            <Skeleton className="size-11 shrink-0 rounded-lg" />
            <Skeleton className="size-11 shrink-0 rounded-lg" />
            <Skeleton className="size-11 shrink-0 rounded-lg" />
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
};
