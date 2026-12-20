import { Skeleton } from "@/components/skeletons/skeleton";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  MobileWorkspaceMenu,
  WorkspaceNavigation,
  type WorkspaceNavigationProps,
} from "./workspace-navigation";

interface WorkspaceShellProps extends Pick<
  WorkspaceNavigationProps,
  "active" | "beforeSignOut"
> {
  children: ReactNode;
  loading?: boolean;
}
const WorkspaceShell = ({
  active,
  children,
  loading,
  beforeSignOut,
}: WorkspaceShellProps) => {
  return (
    <div className="min-h-dvh bg-canvas text-ink md:grid md:grid-cols-[13.5rem_minmax(0,1fr)]">
      <aside className="flex items-center gap-2 border-b border-line bg-paper px-3 py-2 md:sticky md:top-0 md:h-dvh md:flex-col md:items-stretch md:gap-3 md:border-r md:border-b-0 md:px-5 md:py-6">
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2.5 text-lg font-semibold max-md:mr-auto md:min-h-0"
        >
          <Image src="/icon.svg" alt="" width={32} height={32} />
          Ogma
        </Link>
        {loading ? (
          <Skeleton className="size-11 rounded-lg md:hidden" />
        ) : (
          <MobileWorkspaceMenu active={active} beforeSignOut={beforeSignOut} />
        )}
        <div className="hidden min-h-0 flex-1 flex-col gap-3 overflow-y-auto border-t border-line md:mt-2 md:flex md:pt-5">
          <WorkspaceNavigation active={active} beforeSignOut={beforeSignOut} />
        </div>
      </aside>
      <main className="motion-content mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-5 px-4 py-5 md:gap-8 md:p-6 lg:p-10">
        {children}
      </main>
    </div>
  );
};

export { WorkspaceShell };
