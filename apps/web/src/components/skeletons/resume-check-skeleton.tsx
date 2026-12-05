import { WorkspaceShell } from "@/components/layout/workspace-shell";

export const ResumeCheckSkeleton = () => {
  return (
    <WorkspaceShell active="resume-check">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        Resume Check
      </h1>
      <div
        role="status"
        className="flex animate-pulse flex-col gap-5 motion-reduce:animate-none"
      >
        <span className="sr-only">Loading Resume Check…</span>
        <div className="h-5 w-2/3 rounded-lg bg-line" />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="h-28 rounded-2xl bg-paper" />
          <div className="h-28 rounded-2xl bg-paper" />
        </div>
        <div className="h-40 rounded-2xl bg-paper" />
      </div>
    </WorkspaceShell>
  );
};
