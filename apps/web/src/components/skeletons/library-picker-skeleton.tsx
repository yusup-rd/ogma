import { Skeleton, SkeletonRegion } from "./skeleton";

export const LibraryPickerSkeleton = () => {
  return (
    <SkeletonRegion label="Loading Library…">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
        <div className="divide-y divide-line rounded-xl border border-line">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="flex flex-wrap items-center justify-between gap-2 p-3"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-4 w-48 max-w-full" />
              </div>
              <Skeleton className="h-10 w-24 rounded-md" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonRegion>
  );
};
