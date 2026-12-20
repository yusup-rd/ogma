import { z } from "zod";

const uuid = z.uuid();
const inMemory = new Map<string, string>();
const listeners = new Set<() => void>();
const prefix = (jobId: string) => `ogma:attachment:${jobId}:`;

export function subscribeToAttachmentAttempts(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

export function attachmentAttemptsSnapshot(jobId: string) {
  const start = prefix(jobId);
  const keys = new Map(inMemory);
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (
        !key.startsWith(start) ||
        !uuid.safeParse(key.slice(start.length)).success
      )
        continue;
      const id = uuid.safeParse(sessionStorage.getItem(key));
      if (id.success && !keys.has(key)) keys.set(key, id.data);
    }
  } catch {
    // Keep recovery available in this tab when storage is disabled.
  }
  return JSON.stringify(
    Object.fromEntries(
      [...keys]
        .filter(([key]) => key.startsWith(start))
        .map(([key, id]) => [key.slice(start.length), id]),
    ),
  );
}

export function saveAttachmentAttempt(
  jobId: string,
  draftId: string,
  id?: string,
) {
  const key = prefix(jobId) + draftId;
  if (id) inMemory.set(key, id);
  else inMemory.delete(key);
  try {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
  } catch {
    // The in-memory attempt still supports recovery while this tab is open.
  }
  for (const notify of listeners) notify();
}
