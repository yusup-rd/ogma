"use client";

import { useEffect, type CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { Toaster } from "sonner";
import { notify } from "@/lib/notifications/notify";
import { takeArrivalNotification } from "@/lib/notifications/navigation";

export const AppToaster = () => {
  const pathname = usePathname();
  useEffect(() => {
    const message = takeArrivalNotification();
    if (message) notify.success(message);
  }, [pathname]);
  return (
    <Toaster
      theme="light"
      position="bottom-right"
      visibleToasts={3}
      offset={{ bottom: "max(24px, env(safe-area-inset-bottom))", right: 24 }}
      mobileOffset={{
        bottom: "max(16px, env(safe-area-inset-bottom))",
        left: 16,
        right: 16,
      }}
      style={
        { "--font-family": "var(--font-sans)", zIndex: 100 } as CSSProperties
      }
    />
  );
};
