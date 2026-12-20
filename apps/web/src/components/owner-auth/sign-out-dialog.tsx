"use client";

import { notifyAfterNavigation } from "@/lib/notifications/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { LuLogOut } from "react-icons/lu";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";

interface SignOutDialogProps {
  beforeSignOut?: () => Promise<number | null>;
  sidebar?: boolean;
}

const SignOutDialog = ({
  beforeSignOut,
  sidebar = false,
}: SignOutDialogProps) => {
  const client = useQueryClient();
  return (
    <ConfirmationDialog
      trigger={
        <button
          type="button"
          className={`inline-flex min-h-11 items-center rounded-md font-semibold whitespace-nowrap text-muted hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent active:brightness-90 ${sidebar ? "w-full gap-2 px-3 text-sm" : "gap-1.5 px-3 text-xs"}`}
        >
          <LuLogOut aria-hidden="true" className="size-4 shrink-0" />
          Sign out
        </button>
      }
      title="Sign out of Ogma?"
      description="You’ll need to sign in again to access your workspace."
      confirmLabel="Sign out"
      action={async () => {
        if (beforeSignOut && (await beforeSignOut()) === null)
          throw new Error("Save or recover your edits before signing out.");
        const response = await fetch("/api/auth/sign-out", { method: "POST" });
        if (!response.ok) throw new Error("Couldn’t sign out. Try again.");
        await client.cancelQueries();
        client.clear();
        notifyAfterNavigation("Signed out.");
        window.location.replace(new URL("/", window.location.origin));
      }}
    />
  );
};

export { SignOutDialog };
