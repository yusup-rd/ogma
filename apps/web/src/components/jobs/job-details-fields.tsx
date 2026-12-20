import { useState, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import { jobStatusSchema, type JobDetails } from "@ogma/contracts/jobs";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { inputClass, ResizableTextarea } from "@/components/ui/form-fields";
import { jobStatuses } from "@/lib/jobs/job-status";
import { PostingImport } from "./posting-import";

interface JobDetailsFieldsProps {
  matchOnly?: boolean;
  details: JobDetails;
  errors: Partial<Record<keyof JobDetails, string>>;
  idPrefix: string;
  importKey?: number;
  onChange: (details: JobDetails) => void;
  onImportPendingChange?: (pending: boolean) => void;
  onBlur: (field: keyof JobDetails) => void;
  resumeField: ReactNode;
}

export const JobDetailsFields = ({
  matchOnly = false,
  details,
  errors,
  idPrefix,
  importKey = 0,
  onChange,
  onImportPendingChange,
  onBlur,
  resumeField,
}: JobDetailsFieldsProps) => {
  const [enteredLink, setEnteredLink] = useState<{
    url: string;
    key: number;
  }>();
  const textInput = (
    key: "company" | "role" | "postingUrl",
    label: string,
    max: number,
    required = false,
  ) => (
    <div
      className={
        key === "postingUrl"
          ? "grid min-w-0 grid-cols-1 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_auto]"
          : "flex min-w-0 flex-col gap-1.5"
      }
    >
      <label
        htmlFor={`${idPrefix}-${key}`}
        className="col-span-full text-sm font-medium"
      >
        {label}
      </label>
      <input
        id={`${idPrefix}-${key}`}
        type={key === "postingUrl" ? "url" : "text"}
        required={required}
        maxLength={max}
        value={details[key]}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `${idPrefix}-${key}-error` : undefined}
        onBlur={() => onBlur(key)}
        onChange={(event) => {
          if (key === "postingUrl")
            setEnteredLink({ url: event.target.value, key: importKey });
          onChange({ ...details, [key]: event.target.value });
        }}
        className={twMerge(
          inputClass,
          "min-h-11 text-base aria-invalid:border-danger md:text-sm",
        )}
      />
      {key === "postingUrl" && (
        <PostingImport
          key={`posting:${importKey}:${details.postingUrl}`}
          details={details}
          automatic={
            Boolean(details.postingUrl) &&
            enteredLink?.key === importKey &&
            enteredLink.url === details.postingUrl
          }
          onChange={onChange}
          onPendingChange={onImportPendingChange}
        />
      )}
      {errors[key] && (
        <p
          id={`${idPrefix}-${key}-error`}
          className="col-span-full text-sm text-danger"
        >
          {errors[key]}
        </p>
      )}
    </div>
  );
  return (
    <>
      {textInput("postingUrl", "Posting link (optional)", 2000)}
      {textInput("company", "Company", 200, true)}
      {textInput("role", "Role", 200, true)}
      {!matchOnly && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-medium">Stage</span>
            <DropdownSelect
              ariaLabel="Application stage"
              value={details.status}
              options={jobStatuses}
              triggerClassName="min-h-11 text-base md:text-sm"
              onValueChange={(value) => {
                const status = jobStatusSchema.parse(value);
                const validRound =
                  Number.isInteger(details.interviewRound) &&
                  details.interviewRound >= 0 &&
                  details.interviewRound <= 20;
                const round = validRound ? details.interviewRound : 0;
                onChange({
                  ...details,
                  status,
                  appliedOn: status === "saved" ? null : details.appliedOn,
                  interviewRound:
                    status === "interviewing" ? Math.max(1, round) : round,
                });
              }}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor={`${idPrefix}-appliedOn`}
              className="text-sm font-medium"
            >
              Application date
            </label>
            <input
              id={`${idPrefix}-appliedOn`}
              type="date"
              disabled={details.status === "saved"}
              value={details.appliedOn ?? ""}
              aria-invalid={Boolean(errors.appliedOn)}
              aria-describedby={
                errors.appliedOn ? `${idPrefix}-appliedOn-error` : undefined
              }
              onBlur={() => onBlur("appliedOn")}
              onChange={(event) =>
                onChange({ ...details, appliedOn: event.target.value || null })
              }
              className={twMerge(inputClass, "min-h-11 text-base md:text-sm")}
            />
            {errors.appliedOn && (
              <p
                id={`${idPrefix}-appliedOn-error`}
                className="text-sm text-danger"
              >
                {errors.appliedOn}
              </p>
            )}
          </div>
        </div>
      )}
      {!matchOnly && details.status === "interviewing" && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${idPrefix}-round`} className="text-sm font-medium">
            Interview round (optional)
          </label>
          <input
            id={`${idPrefix}-round`}
            type="number"
            min={1}
            max={20}
            step={1}
            inputMode="numeric"
            value={details.interviewRound || ""}
            onBlur={() => onBlur("interviewRound")}
            onChange={(event) =>
              onChange({
                ...details,
                interviewRound: Number(event.target.value),
              })
            }
            aria-invalid={Boolean(errors.interviewRound)}
            aria-describedby={
              errors.interviewRound ? `${idPrefix}-round-error` : undefined
            }
            className={twMerge(inputClass, "min-h-11 text-base md:text-sm")}
          />
          {errors.interviewRound && (
            <p id={`${idPrefix}-round-error`} className="text-sm text-danger">
              {errors.interviewRound}
            </p>
          )}
        </div>
      )}

      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Job description{matchOnly ? "" : " (optional)"}
        <ResizableTextarea
          required={matchOnly}
          rows={matchOnly ? 6 : 4}
          maxLength={50000}
          value={details.description}
          onChange={(event) =>
            onChange({ ...details, description: event.target.value })
          }
          className="text-base md:text-sm"
        />
      </label>
      {resumeField}
    </>
  );
};
