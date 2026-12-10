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

// Match the trimmed text fields in jobDetailsSchema while preserving incomplete
// drafts. Parsing the entire draft here would discard invalid, editable input.
const comparable = (details: JobDetails): JobDetails => ({
  ...details,
  company: details.company.trim(),
  role: details.role.trim(),
  description: details.description.trim(),
  appliedOn: details.status === "saved" ? null : details.appliedOn,
});
const applicationChanged = (a: JobDetails, b: JobDetails) =>
  a.status !== b.status || a.appliedOn !== b.appliedOn;

export function conflictingJobFields(
  baseline: JobDetails,
  draft: JobDetails,
  latest: JobDetails,
) {
  const base = comparable(baseline),
    local = comparable(draft),
    saved = comparable(latest);
  const applicationConflict =
    applicationChanged(local, base) &&
    applicationChanged(saved, base) &&
    applicationChanged(local, saved);
  return fields.filter((field) =>
    field === "status" || field === "appliedOn"
      ? applicationConflict
      : local[field] !== base[field] &&
        saved[field] !== base[field] &&
        local[field] !== saved[field],
  );
}

export function mergeJobDraft(
  baseline: JobDetails,
  draft: JobDetails,
  latest: JobDetails,
  useSavedConflicts = false,
): JobDetails {
  const base = comparable(baseline),
    local = comparable(draft),
    saved = comparable(latest);
  const value = <K extends keyof JobDetails>(field: K): JobDetails[K] =>
    local[field] !== base[field] &&
    (!useSavedConflicts || saved[field] === base[field])
      ? draft[field]
      : latest[field];
  // Stage and application date describe one state. Resolve them as a pair so
  // Saved cannot acquire a date from the other version during a merge.
  const application =
    applicationChanged(local, base) &&
    (!useSavedConflicts || !applicationChanged(saved, base))
      ? local
      : saved;
  return {
    company: value("company"),
    role: value("role"),
    description: value("description"),
    postingUrl: value("postingUrl"),
    status: application.status,
    appliedOn: application.appliedOn,
    interviewRound: value("interviewRound"),
  };
}
