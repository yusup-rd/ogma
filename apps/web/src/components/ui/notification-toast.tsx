"use client";

import { useRef, useState } from "react";
import {
  LuCircleAlert,
  LuCircleCheck,
  LuInfo,
  LuLoaderCircle,
  LuTriangleAlert,
  LuX,
} from "react-icons/lu";
import type {
  NotificationAction,
  NotificationKind,
} from "@/lib/notifications/notification-model";

interface NotificationToastProps {
  kind: NotificationKind;
  title: string;
  action?: NotificationAction;
  onDismiss: () => void;
  onHold: () => void;
}

const statusIcons = {
  success: LuCircleCheck,
  error: LuCircleAlert,
  info: LuInfo,
  warning: LuTriangleAlert,
};
const statusColors = {
  success: "text-success",
  error: "text-danger",
  info: "text-accent",
  warning: "text-warning",
};

export const NotificationToast = ({
  kind,
  title,
  action,
  onDismiss,
  onHold,
}: NotificationToastProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const currentKind = error ? "error" : kind;
  const Icon = statusIcons[currentKind];
  return (
    <div
      role={error ? "alert" : "status"}
      className="notification-toast flex w-full items-center gap-2 rounded-xl border border-line bg-paper py-1.5 pr-1.5 pl-3 text-ink shadow-lg"
    >
      <Icon
        aria-hidden="true"
        className={`size-4.5 shrink-0 ${statusColors[currentKind]}`}
      />
      <p className="min-w-0 flex-1 text-sm leading-snug font-semibold wrap-anywhere">
        {error || title}
      </p>
      {action && (
        <button
          type="button"
          disabled={busy}
          aria-busy={busy}
          onClick={async () => {
            if (pending.current) return;
            pending.current = true;
            setBusy(true);
            setError("");
            onHold();
            try {
              await action.run();
              onDismiss();
            } catch {
              setError(
                action.errorTitle ??
                  `Couldn’t ${action.label.toLowerCase()}. Try again.`,
              );
            } finally {
              pending.current = false;
              setBusy(false);
            }
          }}
          className="pressable-action group inline-flex min-h-11 w-20 shrink-0 items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
        >
          <span className="inline-flex h-8 w-17 items-center justify-center gap-1 rounded-md bg-accent-soft px-2 text-xs font-semibold whitespace-nowrap text-accent group-hover:bg-accent/15">
            {busy && (
              <LuLoaderCircle
                aria-hidden="true"
                className="size-3.5 animate-spin motion-reduce:animate-none"
              />
            )}
            {action.label}
          </span>
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss notification"
        disabled={busy}
        onClick={onDismiss}
        className="pressable-action grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas disabled:opacity-50"
      >
        <LuX aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
};
