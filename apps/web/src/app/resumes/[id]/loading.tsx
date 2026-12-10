import { sectionTitles } from "@/lib/document-prototype/content-presentation";
import { Skeleton, SkeletonRegion } from "@/components/skeletons/skeleton";
import { DocumentPaperSkeleton } from "@/components/skeletons/document-paper-skeleton";

const ResumeLoading = () => {
  return (
    <main className="flex min-h-dvh flex-col bg-canvas text-ink lg:h-dvh">
      <SkeletonRegion
        label="Loading resume editor…"
        className="border-b border-line bg-paper px-4 py-3 lg:min-h-19 lg:px-6"
      >
        <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
          <Skeleton className="h-11 w-10 shrink-0 rounded-lg sm:w-20" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Skeleton className="h-5 w-48 max-w-full" />
            <Skeleton className="h-4 w-36 max-w-full" />
          </div>
          <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto lg:gap-5">
            <Skeleton className="size-11 rounded-lg" />
            <Skeleton className="size-11 rounded-lg" />
            <Skeleton className="size-11 rounded-lg" />
            <Skeleton className="h-11 w-20 rounded-lg" />
          </div>
        </div>
      </SkeletonRegion>
      <div
        aria-hidden="true"
        className="grid grid-cols-2 gap-1 border-b border-line bg-paper p-2 lg:hidden"
      >
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
      <div className="min-h-0 flex-1 lg:grid lg:grid-cols-[minmax(21rem,34.3%)_minmax(0,1fr)]">
        <section className="flex min-h-0 flex-col border-r border-line bg-paper lg:overflow-auto">
          <div
            aria-hidden="true"
            className="flex gap-1 border-b border-line px-4 py-2 lg:px-5"
          >
            {["Content", "Design", "Resume Check"].map((label) => (
              <span
                key={label}
                className="flex min-h-10 items-center rounded-md px-3 text-xs font-semibold text-muted"
              >
                {label}
              </span>
            ))}
          </div>
          <SkeletonRegion
            label="Loading resume sections…"
            className="px-5 py-6"
          >
            <div className="flex flex-col gap-3">
              <Skeleton className="h-11 w-full rounded-lg" />
              {Object.keys(sectionTitles).map((id) => (
                <div
                  key={id}
                  className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line px-4"
                >
                  <Skeleton className="size-4 shrink-0" />
                  <Skeleton className="h-5 w-2/3" />
                  <Skeleton className="size-4" />
                </div>
              ))}
            </div>
          </SkeletonRegion>
        </section>
        <section
          aria-hidden="true"
          className="hidden min-h-0 flex-col gap-3 overflow-hidden bg-preview px-8 pt-5 lg:flex"
        >
          <Skeleton className="min-h-11 w-full rounded-xl" />
          <div className="mx-auto w-full max-w-160">
            <DocumentPaperSkeleton />
          </div>
        </section>
      </div>
    </main>
  );
};
export default ResumeLoading;
