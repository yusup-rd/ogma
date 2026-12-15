"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { requestStatus } from "@/lib/queries/query-client";
import { LuArchive, LuArchiveRestore, LuLoaderCircle } from "react-icons/lu";
import { notify } from "@/lib/notifications/notify";
import { ActionButton } from "./action-button";
import { ConfirmationDialog } from "./confirmation-dialog";

interface ArchiveActionButtonProps {
  archived: boolean;
  noun: string;
  subject: string;
  disabled?: boolean;
  iconOnly?: boolean | "mobile";
  className?: string;
  confirmation?: { title: string; description: string };
  onChange: () => Promise<() => Promise<void>>;
  onRemoved?: () => void;
  errorTitle?: (error: unknown) => string | undefined;
}

export const ArchiveActionButton = ({
  archived,
  noun,
  subject,
  disabled = false,
  iconOnly = false,
  className,
  confirmation,
  onChange,
  onRemoved,
  errorTitle,
}: ArchiveActionButtonProps) => {
  const pending = useRef(false);
  const client = useQueryClient();
  const checkSession = async (error: unknown) => {
    if (requestStatus(error) === 401) {
      await client.cancelQueries();
      client.clear();
      window.location.replace("/");
    }
  };
  const [busy, setBusy] = useState(false);
  const label = archived ? "Restore" : "Archive";
  const perform = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const undo = await onChange();
      onRemoved?.();
      notify.success(`${noun} ${archived ? "restored" : "archived"}`, {
        action: {
          label: "Undo",
          run: async () => {
            try {
              await undo();
            } catch (error) {
              await checkSession(error);
              throw error;
            }
            notify.success("Change undone");
          },
          errorTitle: "Couldn’t undo. Refresh the list.",
        },
      });
    } catch (error) {
      await checkSession(error);
      throw error;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const Icon = busy ? LuLoaderCircle : archived ? LuArchiveRestore : LuArchive;
  const trigger = (
    <ActionButton
      type="button"
      disabled={disabled || busy}
      aria-busy={busy}
      aria-label={`${label} ${subject}`}
      title={`${label} ${noun.toLowerCase()}`}
      className={className}
      onClick={
        confirmation
          ? undefined
          : () => {
              void perform().catch((error: unknown) =>
                notify.error(
                  errorTitle?.(error) ??
                    `Couldn’t ${label.toLowerCase()} ${noun.toLowerCase()}`,
                ),
              );
            }
      }
    >
      <Icon
        aria-hidden="true"
        className={
          busy ? "size-4 animate-spin motion-reduce:animate-none" : "size-4"
        }
      />
      {iconOnly === "mobile" ? (
        <span className="hidden sm:inline">{label}</span>
      ) : (
        !iconOnly && label
      )}
    </ActionButton>
  );
  return confirmation ? (
    <ConfirmationDialog
      trigger={trigger}
      title={confirmation.title}
      description={confirmation.description}
      confirmLabel={label}
      action={perform}
    />
  ) : (
    trigger
  );
};
