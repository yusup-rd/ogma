import Image from "next/image";
import type { ReactNode } from "react";
import { OgmaDocumentArt } from "@/components/ui/ogma-document-art";

interface AuthLayoutProps {
  children: ReactNode;
}

export const AuthLayout = ({ children }: AuthLayoutProps) => {
  return (
    <main className="grid min-h-dvh bg-canvas text-ink lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col px-5 pt-4 sm:px-10 lg:px-14 [@media(min-height:740px)]:pt-8">
        <div className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
          <Image src="/icon.svg" alt="" width={32} height={32} />
          Ogma
        </div>
        <div className="mx-auto flex w-full max-w-96 flex-1 flex-col justify-center py-3 [@media(min-height:740px)]:py-8">
          {children}
        </div>
      </div>
      <aside className="relative m-3 hidden overflow-hidden rounded-[2rem] bg-[#21172f] px-12 py-8 text-white lg:flex lg:flex-col lg:justify-between xl:px-16 [@media(min-height:740px)]:py-14">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(ellipse_at_55%_38%,#62407e,transparent_64%),radial-gradient(ellipse_at_top_right,#413054,transparent_48%)]"
        />
        <OgmaDocumentArt />
        <div className="relative max-w-md">
          <p className="text-4xl leading-[1.08] font-semibold tracking-tight xl:text-5xl">
            Your next move starts here.
          </p>
          <p className="mt-4 max-w-xs text-sm/6 text-[#e2d6ee]">
            Build your resume and track your applications in one workspace.
          </p>
        </div>
      </aside>
    </main>
  );
};
