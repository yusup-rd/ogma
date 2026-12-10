import { z } from "zod";
import { dateInputValue } from "@/lib/formatUtil";

export type ApplicationRangeMode = "all" | "month" | "custom";
export function validApplicationDate(value: string | null) {
  return value && z.iso.date().safeParse(value).success ? value : "";
}
export function monthApplicationRange(month: string) {
  const from = validApplicationDate(`${month}-01`);
  if (!from) return { from: "", to: "" };
  const last = new Date(`${from}T12:00:00.000Z`);
  last.setUTCMonth(last.getUTCMonth() + 1);
  last.setUTCDate(0);
  return { from, to: dateInputValue(last.getTime(), "UTC") };
}
export function currentApplicationDate() {
  return dateInputValue(
    Date.now(),
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
}
