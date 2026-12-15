"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { useRef, useState } from "react";
import {
  LuBriefcase,
  LuFileText,
  LuLibrary,
  LuMenu,
  LuScanText,
  LuX,
} from "react-icons/lu";
import { SignOutDialog } from "@/components/owner-auth/sign-out-dialog";
import { DialogFrame } from "@/components/ui/dialog-frame";

const pages = [
  { id: "resumes", href: "/", label: "Resumes", Icon: LuFileText },
  { id: "library", href: "/library", label: "Library", Icon: LuLibrary },
  {
    id: "resume-check",
    href: "/resume-check",
    label: "Resume Check",
    Icon: LuScanText,
  },
  { id: "jobs", href: "/jobs", label: "Jobs", Icon: LuBriefcase },
] as const;

export interface WorkspaceNavigationProps {
  active: (typeof pages)[number]["id"];
  beforeSignOut?: () => Promise<number | null>;
  onSelectPage?: () => void;
  onLeave?: (href: string) => void;
}

interface MobileWorkspaceMenuProps extends Omit<
  WorkspaceNavigationProps,
  "onLeave"
> {
  onLeave?: (href: string, preserveFocus: () => void) => void;
}

export const WorkspaceNavigation = ({
  active,
  beforeSignOut,
  onLeave,
  onSelectPage,
}: WorkspaceNavigationProps) => {
  return (
    <>
      <nav aria-label="Workspace" className="flex flex-col gap-1">
        {pages.map(({ id, href, label, Icon }) => (
          <Link
            key={id}
            href={href}
            aria-current={id === active ? "page" : undefined}
            onNavigate={(event) => {
              onSelectPage?.();
              if (onLeave) {
                event.preventDefault();
                onLeave(href);
              }
            }}
            className="pressable-action flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-muted hover:bg-canvas hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent"
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            {label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto border-t border-line pt-2">
        <SignOutDialog sidebar beforeSignOut={beforeSignOut} />
      </div>
    </>
  );
};

export const MobileWorkspaceMenu = ({
  active,
  beforeSignOut,
  onLeave,
}: MobileWorkspaceMenuProps) => {
  const [open, setOpen] = useState(false);
  const focusHandled = useRef(false);
  const control =
    "pressable-action inline-flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-canvas active:bg-accent-soft";
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        focusHandled.current = false;
        setOpen(next);
      }}
    >
      <Dialog.Trigger
        aria-label="Open navigation"
        className={control + " md:hidden"}
      >
        <LuMenu className="size-5" aria-hidden="true" />
      </Dialog.Trigger>
      <DialogFrame
        size="sm"
        gap={3}
        responsivePadding={false}
        contentClassName="top-2 right-2 left-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-xs translate-x-0 translate-y-0 p-2"
        contentProps={{
          "aria-describedby": undefined,
          onCloseAutoFocus: (event) => {
            if (focusHandled.current) event.preventDefault();
          },
          style: { transformOrigin: "top right" },
        }}
      >
        <div className="flex items-center justify-between gap-2 pl-3">
          <Dialog.Title className="font-semibold">Ogma</Dialog.Title>
          <Dialog.Close aria-label="Close navigation" className={control}>
            <LuX className="size-5" aria-hidden="true" />
          </Dialog.Close>
        </div>
        <WorkspaceNavigation
          active={active}
          beforeSignOut={beforeSignOut}
          onSelectPage={() => setOpen(false)}
          onLeave={
            onLeave
              ? (href) =>
                  onLeave(href, () => {
                    focusHandled.current = true;
                  })
              : undefined
          }
        />
      </DialogFrame>
    </Dialog.Root>
  );
};
