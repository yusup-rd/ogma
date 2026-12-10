import type { JobDetails } from "@ogma/contracts/jobs";

export const jobDetailLabels = {
  company: "Company",
  role: "Role",
  description: "Job description",
  postingUrl: "Job posting",
  status: "Stage",
  appliedOn: "Application date",
  interviewRound: "Interview round",
} satisfies Record<keyof JobDetails, string>;

const fields = Object.keys(jobDetailLabels) as (keyof JobDetails)[];

export function conflictingJobFields(
  baseline: JobDetails,
  draft: JobDetails,
  latest: JobDetails,
) {
  return fields.filter(
    (field) =>
      draft[field] !== baseline[field] &&
      latest[field] !== baseline[field] &&
      draft[field] !== latest[field],
  );
}

export function mergeJobDraft(
  baseline: JobDetails,
  draft: JobDetails,
  latest: JobDetails,
  useSavedConflicts = false,
): JobDetails {
  const value = <K extends keyof JobDetails>(field: K): JobDetails[K] =>
    draft[field] !== baseline[field] &&
    (!useSavedConflicts || latest[field] === baseline[field])
      ? draft[field]
      : latest[field];
  return {
    company: value("company"),
    role: value("role"),
    description: value("description"),
    postingUrl: value("postingUrl"),
    status: value("status"),
    appliedOn: value("appliedOn"),
    interviewRound: value("interviewRound"),
  };
}
