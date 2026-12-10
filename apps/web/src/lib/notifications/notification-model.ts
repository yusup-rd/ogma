export type NotificationKind = "success" | "error" | "info" | "warning";

export interface NotificationAction {
  label: string;
  run: () => void | Promise<void>;
  errorTitle?: string;
}

export interface NotificationOptions {
  id?: string;
  duration?: number;
  action?: NotificationAction;
}
