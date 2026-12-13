import { Skeleton, SkeletonRegion } from "./skeleton";

export const CheckpointListSkeleton = () => {
  return (
    <SkeletonRegion label="Loading checkpoints…">
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2"
        >
          <div className="flex min-w-0 flex-col gap-1">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-52 max-w-full" />
          </div>
          <Skeleton className="h-11 w-22 rounded-lg" />
        </div>
      ))}
    </SkeletonRegion>
  );
};
