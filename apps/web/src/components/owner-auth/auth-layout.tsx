import Image from "next/image";
import type { ReactNode } from "react";
import { LuBriefcaseBusiness, LuCheck, LuFileText } from "react-icons/lu";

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
        <div
          aria-hidden="true"
          className="relative my-auto grid min-h-76 place-items-center [@media(min-height:740px)]:min-h-88"
        >
          <div className="absolute h-68 w-50 -translate-x-12 -rotate-12 rounded-2xl border border-white/25 bg-white/10" />
          <div className="relative flex h-72 w-52 rotate-6 flex-col gap-5 rounded-2xl border border-white/80 bg-[#fdfaf7] p-5 text-ink shadow-2xl shadow-black/35">
            <div className="grid size-9 place-items-center rounded-lg bg-accent-soft text-accent">
              <LuFileText className="size-4" />
            </div>
            <div className="grid gap-2">
              <span className="h-2.5 w-3/4 rounded-full bg-[#4b3560]" />
              <span className="h-1.5 w-1/2 rounded-full bg-[#b49dc5]" />
            </div>
            <div className="grid gap-2 border-t border-line pt-4">
              <span className="h-1.5 w-1/3 rounded-full bg-[#7d6396]" />
              <span className="h-1.5 w-full rounded-full bg-line" />
              <span className="h-1.5 w-5/6 rounded-full bg-line" />
              <span className="h-1.5 w-full rounded-full bg-line" />
            </div>
            <div className="grid gap-2 border-t border-line pt-4">
              <span className="h-1.5 w-1/3 rounded-full bg-[#7d6396]" />
              <span className="h-1.5 w-full rounded-full bg-line" />
              <span className="h-1.5 w-3/4 rounded-full bg-line" />
            </div>
          </div>
          <div className="absolute top-[62%] left-[57%] flex items-center gap-3 rounded-xl border border-white/25 bg-[#3b2a4f] px-3 py-2.5 shadow-xl shadow-black/25">
            <div className="grid size-7 place-items-center rounded-md bg-white/15">
              <LuBriefcaseBusiness className="size-3.5" />
            </div>
            <div className="grid w-11 gap-1.5">
              <span className="h-1.5 rounded-full bg-white/75" />
              <span className="h-1 w-2/3 rounded-full bg-white/35" />
            </div>
            <LuCheck className="size-3.5 text-[#c5ebd7]" />
          </div>
        </div>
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
