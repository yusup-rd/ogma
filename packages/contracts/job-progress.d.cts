import type { Job } from "./jobs.cjs";
export interface ApplicationFlowNode {
  id: string;
  stage: string;
  label: string;
  depth: number;
  count: number;
  current: number;
  applicationIds: string[];
}
export interface ApplicationFlowLink {
  source: string;
  target: string;
  count: number;
  applicationIds: string[];
}
export interface ApplicationFlow {
  total: number;
  nodes: ApplicationFlowNode[];
  links: ApplicationFlowLink[];
}
export function applicationPath(
  job: Pick<Job, "status" | "interviewRound" | "statusHistory">,
): string[];
export function filterApplicationDates<T extends Pick<Job, "appliedOn">>(
  jobs: T[],
  from?: string,
  to?: string,
): T[];
export function buildApplicationFlow(jobs: Job[]): ApplicationFlow;
