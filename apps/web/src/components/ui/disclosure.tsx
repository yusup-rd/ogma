import type { ReactNode } from "react";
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
  return (
    <details
      open={defaultOpen}
      className={twMerge(
        "min-w-0 [&[open]>summary>svg]:rotate-90",
        variant === "card" &&
          "rounded-xl border border-line bg-paper [&[open]>summary]:rounded-b-none",
        className,
      )}
    >
      <summary
        className={twMerge(
          "flex min-h-12 list-none items-center gap-3 px-4 py-3 text-left text-sm font-semibold focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden",
          variant === "card" && "rounded-xl",
          highlight && "hover:bg-canvas active:bg-accent-soft",
        )}
      >
        <LuChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted"
        />
        <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
        {trailing && <span className="shrink-0">{trailing}</span>}
      </summary>
      <div className={twMerge("border-t border-line p-4", contentClassName)}>
        {children}
      </div>
    </details>
  );
};
