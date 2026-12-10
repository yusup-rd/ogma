"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { motionDuration } from "@/lib/motion";

interface CollapsibleProps {
  open: boolean;
  children: ReactNode;
  id?: string;
  className?: string;
  /** Deferred editors mount on demand and unmount only after closing finishes. */
  unmountOnClose?: boolean;
}

export const Collapsible = ({
  open,
  children,
  id,
  className,
  unmountOnClose = false,
}: CollapsibleProps) => {
  const [present, setPresent] = useState(open);
  const region = useRef<HTMLDivElement>(null);
  if (open && !present) setPresent(true);

  useEffect(() => {
    if (open) return;
    const element = region.current;
    if (!element) return;
    // A programmatic collapse must never strand focus inside an inert region.
    if (element.contains(document.activeElement) && id) {
      Array.from(document.querySelectorAll<HTMLElement>("[aria-controls]"))
        .find((trigger) => trigger.getAttribute("aria-controls") === id)
        ?.focus();
    }
    if (!unmountOnClose) return;
    const duration = motionDuration(element, "--motion-panel");
    const timeout = window.setTimeout(() => setPresent(false), duration);
    return () => window.clearTimeout(timeout);
  }, [open, id, unmountOnClose]);

  return (
    <div
      ref={region}
      id={id}
      className="motion-collapse"
      data-open={open}
      inert={!open}
      aria-hidden={!open}
    >
      <div className="motion-collapse-clip">
        <div className={className}>
          {(!unmountOnClose || present) && children}
        </div>
      </div>
    </div>
  );
};
