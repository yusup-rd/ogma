import type { ReactNode } from "react";
import { twMerge } from "tailwind-merge";

interface SkeletonProps {
  className?: string;
}
interface SkeletonRegionProps extends SkeletonProps {
  label: string;
  children: ReactNode;
}

export const Skeleton = ({ className }: SkeletonProps) => {
  return (
    <span
      aria-hidden="true"
      className={twMerge("block h-4 rounded-md bg-line", className)}
    />
  );
};

export const SkeletonRegion = ({
  label,
  children,
  className,
}: SkeletonRegionProps) => {
  return (
    <div
      role="status"
      aria-busy="true"
      className={twMerge(
        "min-w-0 animate-pulse motion-reduce:animate-none",
        className,
      )}
    >
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
};
