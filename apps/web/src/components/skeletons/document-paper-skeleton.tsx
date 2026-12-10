import { Skeleton } from "./skeleton";

interface DocumentPaperSkeletonProps {
  paper?: "A4" | "Letter";
}
export const DocumentPaperSkeleton = ({
  paper = "A4",
}: DocumentPaperSkeletonProps) => {
  return (
    <div
      aria-hidden="true"
      className={`flex w-full animate-pulse flex-col gap-5 rounded-sm border border-line bg-paper p-[10%] shadow-sm motion-reduce:animate-none ${paper === "Letter" ? "aspect-8.5/11" : "aspect-210/297"}`}
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="h-1.5 w-1/2" />
      </div>
      {[0, 1, 2].map((section) => (
        <div key={section} className="flex flex-col gap-2">
          <Skeleton className="h-2 w-1/3" />
          <Skeleton className="h-1 w-full" />
          <Skeleton className="h-1 w-full" />
          <Skeleton className="h-1 w-3/4" />
        </div>
      ))}
    </div>
  );
};
