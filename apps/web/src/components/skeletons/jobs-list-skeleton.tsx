export const JobsListSkeleton = () => {
  return (
    <div
      role="status"
      className="min-w-0 animate-pulse divide-y divide-line overflow-hidden rounded-2xl border border-line bg-paper motion-reduce:animate-none"
    >
      <span className="sr-only">Loading jobs…</span>
      {[0, 1, 2, 3].map((index) => (
        <div
          key={index}
          aria-hidden="true"
          className="flex items-center gap-4 px-4 py-3"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="h-4 w-2/3 rounded bg-line" />
            <div className="h-3 w-1/2 rounded bg-line" />
          </div>
          <div className="h-8 w-24 rounded-lg bg-canvas" />
        </div>
      ))}
    </div>
  );
};
