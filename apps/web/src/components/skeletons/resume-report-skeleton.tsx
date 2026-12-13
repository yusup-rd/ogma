import { Skeleton, SkeletonRegion } from "./skeleton";

export const ResumeReportSkeleton = () => {
  return (
    <SkeletonRegion label="Loading saved reports…">
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
        <div className="flex flex-col items-start gap-5 rounded-2xl border border-line bg-canvas p-5 sm:flex-row sm:items-center sm:gap-6">
          <Skeleton className="h-28 w-44 shrink-0 self-center rounded-t-full sm:self-auto" />
          <div className="flex w-full min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-7 w-48 max-w-full" />
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-4 w-full" />
          </div>
        </div>
      </div>
    </SkeletonRegion>
  );
};

interface ResumeReviewSkeletonProps {
  uploaded?: boolean;
}
export const ResumeReviewSkeleton = ({
  uploaded = false,
}: ResumeReviewSkeletonProps) => {
  return (
    <SkeletonRegion
      label={uploaded ? "Loading uploaded resume…" : "Loading resume…"}
      className="rounded-2xl border border-line bg-paper p-4 sm:p-6"
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
          <div className="flex min-w-0 flex-col gap-1">
            <Skeleton className="h-7 w-48 max-w-full" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
          {!uploaded && <Skeleton className="h-11 w-28 rounded-lg" />}
        </div>
        {uploaded && (
          <div className="flex flex-col gap-3 rounded-xl border border-line p-4">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}
        <div className="flex flex-col gap-3 rounded-xl border border-line p-4">
          <Skeleton className="h-5 w-5/6" />
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-11 w-44 rounded-lg" />
            <Skeleton className="h-11 w-36 rounded-lg" />
          </div>
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    </SkeletonRegion>
  );
};
