import type { LibraryKind } from "@ogma/contracts/content-library";
import { contactFields } from "@/components/document-prototype/resume-entry-fields/form-primitives";
import { linkFields } from "@/lib/content-library/library-content";
import { Skeleton, SkeletonRegion } from "./skeleton";

interface LibrarySectionSkeletonProps {
  kind: LibraryKind;
}
export const LibrarySectionSkeleton = ({
  kind,
}: LibrarySectionSkeletonProps) => {
  const fieldCount =
    kind === "personal"
      ? contactFields.filter(
          ([key]) => !linkFields.some((field) => field === key),
        ).length + 1
      : linkFields.length;
  return (
    <SkeletonRegion label="Loading Library section…">
      {kind === "personal" || kind === "links" ? (
        <div className="flex flex-col gap-4">
          <div
            className={
              kind === "personal"
                ? "grid gap-3 sm:grid-cols-2"
                : "flex flex-col gap-4"
            }
          >
            {Array.from({ length: fieldCount }, (_, index) => (
              <div key={index} className="flex flex-col gap-1">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-10.5 w-full rounded-lg md:h-10" />
              </div>
            ))}
          </div>
          {kind === "personal" && (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-24" />
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-canvas p-2.5">
                <Skeleton className="size-11 shrink-0 rounded-md" />
                <div className="flex min-w-32 flex-1 flex-col gap-1">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-48 max-w-full" />
                </div>
                <Skeleton className="h-11 w-20 rounded-lg md:h-9" />
              </div>
            </div>
          )}
          <Skeleton className="h-11 w-28 self-end rounded-lg" />
        </div>
      ) : kind === "summary" ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-[calc(5lh+1.125rem)] w-full rounded-lg text-sm" />
          <Skeleton className="h-11 w-28" />
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="flex items-center justify-between gap-2 rounded-xl border border-line p-2"
            >
              <div className="flex min-h-13 flex-1 flex-col justify-center gap-2">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-4 w-2/3" />
              </div>
              <Skeleton className="size-11 rounded-lg sm:w-26" />
            </div>
          ))}
        </div>
      )}
    </SkeletonRegion>
  );
};
