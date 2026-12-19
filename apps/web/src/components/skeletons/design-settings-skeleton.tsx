import { Skeleton, SkeletonRegion } from "./skeleton";
import { TemplateGallerySkeleton } from "./template-gallery-skeleton";

export const DesignSettingsSkeleton = () => {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <SkeletonRegion label="Loading design settings…">
        <div className="flex gap-1 rounded-xl border border-line bg-canvas p-1">
          <Skeleton className="h-11 flex-1 rounded-lg md:h-9" />
          <Skeleton className="h-11 flex-1 rounded-lg md:h-9" />
        </div>
      </SkeletonRegion>
      <TemplateGallerySkeleton />
      <SkeletonRegion label="Loading styling controls…">
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Styling</h3>
          <div className="grid grid-cols-2 gap-3">
            {["Font family", "Line height", "List line height"].map(
              (label, index) => (
                <div
                  key={label}
                  className={
                    index === 0
                      ? "col-span-2 flex flex-col gap-1"
                      : "flex flex-col gap-1"
                  }
                >
                  <span className="text-xs font-semibold">{label}</span>
                  <Skeleton className="h-10 w-full rounded-lg" />
                </div>
              ),
            )}
          </div>
        </div>
      </SkeletonRegion>
    </div>
  );
};
