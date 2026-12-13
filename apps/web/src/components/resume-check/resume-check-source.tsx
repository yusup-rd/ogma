"use client";

import {
  LuArrowUpRight,
  LuFileText,
  LuUpload,
  LuShieldCheck,
} from "react-icons/lu";

interface ResumeSourceCardsProps {
  mode: "saved" | "upload";
  disabled?: boolean;
  onSelect?: (mode: "saved" | "upload") => void;
}

const sources = [
  {
    id: "saved",
    title: "Saved resume",
    description: "Choose a resume from your workspace.",
    Icon: LuFileText,
  },
  {
    id: "upload",
    title: "Upload a file",
    description: "Check an existing PDF or Word document.",
    Icon: LuUpload,
  },
] as const;

export const ResumeCheckHeader = () => {
  return (
    <header className="flex flex-col gap-3">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        Resume Check
      </h1>
      <p className="max-w-2xl text-sm leading-relaxed text-muted">
        Find common ATS issues and get evidence behind your next edit. Choose a
        saved resume or check a file you already have.
      </p>
    </header>
  );
};

export const ResumeSourceCards = ({
  mode,
  disabled = false,
  onSelect,
}: ResumeSourceCardsProps) => {
  return (
    <div aria-label="Resume source" className="grid grid-cols-2 gap-3">
      {sources.map(({ id, title, description, Icon }) => (
        <button
          type="button"
          key={id}
          aria-pressed={mode === id}
          disabled={disabled}
          onClick={() => onSelect?.(id)}
          className={`pressable-action flex min-w-0 items-center gap-3 rounded-2xl border p-4 text-left disabled:opacity-60 sm:items-start sm:gap-4 sm:p-5 ${mode === id ? "border-accent bg-paper ring-1 ring-accent" : "border-line bg-paper hover:border-accent/50"}`}
        >
          <span
            className={`grid size-9 shrink-0 place-items-center rounded-xl sm:size-11 ${mode === id ? "bg-accent-soft text-accent" : "bg-canvas text-muted"}`}
          >
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-sm font-semibold sm:text-base">{title}</span>
            <span className="hidden text-sm leading-relaxed text-muted sm:block">
              {description}
            </span>
          </span>
          <LuArrowUpRight
            aria-hidden="true"
            className={`hidden size-4 shrink-0 sm:block ${mode === id ? "text-accent" : "text-muted"}`}
          />
        </button>
      ))}
    </div>
  );
};

export const ResumeCheckPrivacy = () => {
  return (
    <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
      <LuShieldCheck aria-hidden="true" className="size-4 shrink-0" /> You
      control what is sent to AI. A score reflects the checks completed and
      cannot guarantee how an employer’s ATS will read your resume.
    </p>
  );
};
