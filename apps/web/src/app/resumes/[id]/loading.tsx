import { sectionTitles } from "@/lib/document-prototype/content-presentation";
import { Skeleton, SkeletonRegion } from "@/components/skeletons/skeleton";
import { DocumentPaperSkeleton } from "@/components/skeletons/document-paper-skeleton";

const ResumeLoading = () => {
  return (
    <main className="flex min-h-dvh flex-col bg-canvas text-ink lg:h-dvh">
      <SkeletonRegion
        label="Loading resume editor…"
        className="border-b border-line bg-paper p-2 sm:px-4 sm:py-3 lg:min-h-19 lg:px-6"
      >
        <div className="flex items-center gap-1 sm:gap-3">
          <Skeleton className="hidden h-11 w-20 shrink-0 rounded-lg md:block" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Skeleton className="h-5 w-48 max-w-full" />
            <Skeleton className="h-4 w-36 max-w-full" />
          </div>
          <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2 lg:gap-5">
            <Skeleton className="size-11 rounded-lg" />
            <Skeleton className="size-11 rounded-lg" />
            <Skeleton className="size-11 rounded-lg" />
            <Skeleton className="size-11 rounded-lg md:w-20" />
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
            className="flex gap-1 border-b border-line p-2 sm:px-4 lg:px-5"
          >
            {["Content", "Design", "Resume Check"].map((label) => (
              <span
                key={label}
                className="flex min-h-11 flex-auto items-center justify-center rounded-md px-1 text-xs font-semibold text-muted sm:flex-none sm:px-3"
              >
                {label}
              </span>
            ))}
          </div>
          <SkeletonRegion
            label="Loading resume sections…"
            className="p-4 sm:px-5 sm:py-6"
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
