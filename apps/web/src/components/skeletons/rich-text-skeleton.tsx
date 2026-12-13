import { Skeleton, SkeletonRegion } from "./skeleton";

export const RichTextSkeleton = () => {
  return (
    <SkeletonRegion label="Loading text editor…">
      <div className="flex flex-col gap-1">
        <Skeleton className="h-4 w-24" />
        <div className="overflow-hidden rounded-lg border border-line bg-paper">
          <div className="flex gap-0.5 border-b border-line bg-canvas p-1">
            {[0, 1, 2, 3, 4].map((index) => (
              <Skeleton key={index} className="size-9 bg-line/60" />
            ))}
          </div>
          <div className="flex min-h-[calc(4lh+1.25rem)] flex-col gap-2 px-3 py-2.5 text-sm">
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      </div>
    </SkeletonRegion>
  );
};
