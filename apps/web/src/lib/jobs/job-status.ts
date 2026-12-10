import type { JobStatus } from "@ogma/contracts/jobs";

export const jobStatuses: { value: JobStatus; label: string }[] = [
  { value: "saved", label: "Saved" },
  { value: "applied", label: "Applied" },
  { value: "interviewing", label: "Interviewing" },
  { value: "offer", label: "Offer" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
  { value: "withdrawn", label: "Withdrawn" },
  { value: "no_response", label: "No response" },
];
export function jobStatusLabel(status: JobStatus) {
  return jobStatuses.find(({ value }) => value === status)?.label ?? status;
}
