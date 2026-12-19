import { Skeleton, SkeletonRegion } from "./skeleton";

export const ResumesListSkeleton = () => {
  return (
    <SkeletonRegion
      label="Loading resumes…"
      className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-paper"
    >
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          className="grid grid-cols-1 items-center gap-x-3 gap-y-1 border-b border-line px-3 py-3 last:border-0 sm:grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_8rem_auto] md:px-5"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Skeleton className="size-10 shrink-0 rounded-lg bg-accent-soft" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-5 w-40 max-w-full" />
              <Skeleton className="h-4 w-56 max-w-full" />
            </div>
          </div>
          <div className="col-start-1 row-start-2 ml-13 flex gap-1.5 md:col-start-2 md:row-start-1 md:ml-0 md:flex-col">
            <Skeleton className="h-4 w-14" />
            <Skeleton className="h-4 w-20" />
          </div>
          <div className="flex gap-2 max-sm:mt-2 max-sm:ml-13 sm:col-start-2 sm:row-span-2 sm:row-start-1 md:col-start-3 md:row-span-1">
            {[0, 1, 2].map((action) => (
              <Skeleton key={action} className="size-11 rounded-lg" />
            ))}
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
};
