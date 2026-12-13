"use client";

import { useId, useState, type ReactNode } from "react";
import { Collapsible } from "./collapsible";
import { LuChevronRight } from "react-icons/lu";
import { twMerge } from "tailwind-merge";

interface DisclosureProps {
  title: ReactNode;
  children: ReactNode;
  trailing?: ReactNode;
  defaultOpen?: boolean;
  highlight?: boolean;
  variant?: "card" | "plain";
  className?: string;
  contentClassName?: string;
}

export const Disclosure = ({
  title,
  children,
  trailing,
  defaultOpen = false,
  highlight = true,
  variant = "card",
  className,
  contentClassName,
}: DisclosureProps) => {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div
      className={twMerge(
        "min-w-0",
        variant === "card" && "rounded-xl border border-line bg-paper",
        className,
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
        className={twMerge(
          "flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold focus-visible:-outline-offset-2",
          variant === "card" && "rounded-xl",
          open && variant === "card" && "rounded-b-none",
          highlight && "hover:bg-canvas active:bg-accent-soft",
        )}
      >
        <LuChevronRight
          aria-hidden="true"
          className={`motion-chevron size-4 shrink-0 text-muted ${open ? "rotate-90" : ""}`}
        />
        <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
        {trailing && <span className="shrink-0">{trailing}</span>}
      </button>
      <Collapsible
        id={id}
        open={open}
        className={twMerge("border-t border-line p-4", contentClassName)}
      >
        {children}
      </Collapsible>
    </div>
  );
};
