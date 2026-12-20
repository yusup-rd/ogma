"use client";

import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { createQueryClient } from "@/lib/queries/query-client";
import { installWorkspaceHistory } from "@/lib/resumes/workspace-history";

interface QueryProviderProps {
  children: ReactNode;
}

export const QueryProvider = ({ children }: QueryProviderProps) => {
  const [client] = useState(createQueryClient);
  useEffect(() => {
    installWorkspaceHistory();
  }, []);
  useEffect(() => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    document.cookie = `ogma-time-zone=${encodeURIComponent(timeZone)}; Path=/; SameSite=Lax; Max-Age=31536000${location.protocol === "https:" ? "; Secure" : ""}`;
  }, []);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

export const ClearSessionQueries = () => {
  const client = useQueryClient();
  useEffect(() => {
    void client.cancelQueries();
    client.clear();
  }, [client]);
  return null;
};
