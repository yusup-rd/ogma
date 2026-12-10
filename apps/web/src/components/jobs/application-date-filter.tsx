"use client";

import { DropdownSelect } from "@/components/ui/dropdown-select";
import {
  currentApplicationDate,
  monthApplicationRange,
  type ApplicationRangeMode,
} from "@/lib/jobs/application-dates";

interface ApplicationDateFilterProps {
  mode: ApplicationRangeMode;
  from: string;
  to: string;
  onChange: (mode: ApplicationRangeMode, from: string, to: string) => void;
}

export const ApplicationDateFilter = ({
  mode,
  from,
  to,
  onChange,
}: ApplicationDateFilterProps) => {
  const inputClass =
    "min-h-11 min-w-0 rounded-lg border border-line bg-paper px-3 text-base sm:text-sm";
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex w-full min-w-36 flex-col gap-1.5 sm:w-44">
        <span className="text-xs font-medium text-muted">Applied</span>
        <DropdownSelect
          ariaLabel="Application date range"
          value={mode}
          options={[
            { value: "all", label: "All time" },
            { value: "month", label: "By month" },
            { value: "custom", label: "Custom dates" },
          ]}
          triggerClassName="min-h-11 text-base sm:text-sm"
          onValueChange={(value) => {
            if (value === "all") onChange("all", "", "");
            else if (value === "month") {
              const range = monthApplicationRange(
                currentApplicationDate().slice(0, 7),
              );
              onChange("month", range.from, range.to);
            } else {
              const today = currentApplicationDate();
              onChange("custom", from || today, to || today);
            }
          }}
        />
      </div>
      {mode === "month" && (
        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted">
          Month
          <input
            type="month"
            aria-label="Application month"
            value={from.slice(0, 7)}
            onChange={(event) => {
              const range = monthApplicationRange(event.target.value);
              onChange("month", range.from, range.to);
            }}
            className={inputClass}
          />
        </label>
      )}
      {mode === "custom" && (
        <>
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-medium text-muted sm:flex-none">
            From
            <input
              type="date"
              value={from}
              aria-label="Applied from"
              onChange={(event) => onChange("custom", event.target.value, to)}
              className={inputClass}
            />
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-medium text-muted sm:flex-none">
            To
            <input
              type="date"
              value={to}
              aria-label="Applied through"
              onChange={(event) => onChange("custom", from, event.target.value)}
              className={inputClass}
            />
          </label>
        </>
      )}
    </div>
  );
};
