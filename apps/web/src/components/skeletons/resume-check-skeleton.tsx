import {
  ResumeCheckHeader,
  ResumeCheckPrivacy,
  ResumeSourceCards,
} from "@/components/resume-check/resume-check-source";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { Skeleton, SkeletonRegion } from "./skeleton";

export const ResumeCheckSkeleton = () => {
  return (
    <WorkspaceShell loading active="resume-check">
      <ResumeCheckHeader />
      <SkeletonRegion label="Loading Resume Check…">
        <div className="flex flex-col gap-5">
          <ResumeSourceCards mode="saved" disabled />
          <div className="flex flex-col gap-3 rounded-2xl border border-line bg-paper p-5">
            <h2 className="text-sm font-semibold">Choose a saved resume</h2>
            <Skeleton className="h-11 w-full rounded-lg md:h-10" />
            <p className="text-xs leading-relaxed text-muted">
              Checks use the latest saved version. Reports are shared with
              Resume Check in the editor.
            </p>
          </div>
        </div>
      </SkeletonRegion>
      <ResumeCheckPrivacy />
    </WorkspaceShell>
  );
};
