import type { ReactNode } from "react";
import { twMerge } from "tailwind-merge";

interface InlineAlertProps {
  children: ReactNode;
  className?: string;
}

const InlineAlert = ({ children, className = "" }: InlineAlertProps) => {
  return (
    <p role="alert" className={twMerge("text-sm text-danger", className)}>
      {children}
    </p>
  );
};

export { InlineAlert };
