"use client";

import { useRef, useState } from "react";
import { AuthActionError } from "@/lib/owner-auth/auth-flow";

export const useAuthAction = () => {
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    if (active.current) return;
    active.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof AuthActionError
          ? cause.message
          : "Something went wrong. Try again.",
      );
    } finally {
      active.current = false;
      setPending(false);
    }
  };
  return { error, pending, run };
};
