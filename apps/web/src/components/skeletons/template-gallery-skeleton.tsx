import { Skeleton, SkeletonRegion } from "./skeleton";

export const TemplateGallerySkeleton = () => {
  return (
    <SkeletonRegion label="Loading templates…" className="@container/picker">
      <div className="flex flex-col gap-3">
        <h3 className="flex min-h-8 items-center text-base font-semibold">
          Templates
        </h3>
        <div className="grid grid-cols-2 gap-2.5 @min-[25rem]/picker:grid-cols-3">
          {[0, 1].map((index) => (
            <div
              key={index}
              className="grid min-h-42 min-w-0 content-start justify-items-center gap-2 rounded-xl border border-line bg-canvas px-2.5 py-3"
            >
              <Skeleton className="aspect-210/297 h-auto w-22 rounded-md bg-paper" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonRegion>
  );
};
