import { Skeleton, SkeletonRegion } from "./skeleton";

export const JobsOverviewSkeleton = () => {
  return (
    <SkeletonRegion label="Loading application outcomes…">
      <div className="flex flex-col gap-7 md:gap-8">
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div
              key={index}
              className="flex flex-col gap-1 border-l border-line pl-4"
            >
              <Skeleton className="h-4 w-24 max-w-full" />
              <Skeleton className="h-9 w-12" />
            </div>
          ))}
        </div>
        <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-paper p-4 sm:p-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">Application outcomes</h2>
            <p className="text-sm leading-relaxed text-muted">
              Follow applications through the stages you’ve recorded. Select a
              stage to filter the list.
            </p>
          </div>
          <div className="flex h-64 items-center justify-between gap-5 overflow-hidden">
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className="flex h-full flex-1 flex-col justify-center gap-4"
              >
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-24 w-full rounded-xl bg-accent-soft" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </SkeletonRegion>
  );
};
