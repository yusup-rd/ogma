import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { LibrarySectionSkeleton } from "@/components/skeletons/library-section-skeleton";
import { Skeleton } from "@/components/skeletons/skeleton";
import { librarySections } from "@ogma/contracts/content-library";

const LibraryLoading = () => {
  return (
    <WorkspaceShell active="library" loading>
      <header>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Content library
        </h1>
        <p className="mt-2 text-sm text-muted">
          Store reusable details for your resumes.
        </p>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <div aria-hidden="true" className="flex flex-col gap-1.5 lg:hidden">
          <span className="text-sm font-medium">Library section</span>
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
        <div
          aria-hidden="true"
          className="hidden rounded-2xl border border-line bg-paper p-2 lg:block"
        >
          <p className="px-2 pt-2 pb-3 text-xs font-semibold text-muted">
            Sections
          </p>
          <div className="flex flex-wrap gap-1 lg:flex-col">
            {Object.values(librarySections).map(({ label }) => (
              <span
                key={label}
                className="flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold"
              >
                {label}
              </span>
            ))}
          </div>
        </div>
        <section className="min-w-0 rounded-2xl border border-line bg-paper p-4 sm:p-6">
          <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <h2 className="text-2xl font-semibold tracking-tight">
              {librarySections.personal.label}
            </h2>
            <Skeleton className="h-11 w-32 rounded-lg" />
          </header>
          <LibrarySectionSkeleton kind="personal" />
        </section>
      </div>
    </WorkspaceShell>
  );
};
export default LibraryLoading;
