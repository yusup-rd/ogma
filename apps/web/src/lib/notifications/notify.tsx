"use client";

import { toast as sonnerToast } from "sonner";
import { NotificationToast } from "@/components/ui/notification-toast";
import type {
  NotificationKind,
  NotificationOptions,
} from "./notification-model";

function show(
  kind: NotificationKind,
  title: string,
  options: NotificationOptions = {},
) {
  const render = (id: string | number) => (
    <NotificationToast
      kind={kind}
      title={title}
      action={options.action}
      onDismiss={() => sonnerToast.dismiss(id)}
      onHold={() => {
        sonnerToast.custom(render, { id, duration: Infinity });
      }}
    />
  );
  return sonnerToast.custom(render, {
    id: options.id,
    duration:
      options.duration ??
      (options.action ? 8000 : kind === "error" ? 6000 : 4000),
  });
}

export const notify = {
  success: (title: string, options?: NotificationOptions) =>
    show("success", title, options),
  error: (title: string, options?: NotificationOptions) =>
    show("error", title, options),
  info: (title: string, options?: NotificationOptions) =>
    show("info", title, options),
  warning: (title: string, options?: NotificationOptions) =>
    show("warning", title, options),
};
