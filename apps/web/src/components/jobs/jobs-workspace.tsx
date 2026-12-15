"use client";

import { MotionList } from "@/components/ui/motion-list";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  LuListChecks,
  LuSparkles,
  LuPlus,
  LuRefreshCw,
  LuSearch,
  LuX,
} from "react-icons/lu";
import type { Job, ResumeAttachment } from "@ogma/contracts/jobs";
import {
  applicationPath,
  buildApplicationFlow,
  filterApplicationDates,
} from "@ogma/contracts/job-progress";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { ActionButton } from "@/components/ui/action-button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { JobsOverviewSkeleton } from "@/components/skeletons/jobs-overview-skeleton";
import { JobsListSkeleton } from "@/components/skeletons/jobs-list-skeleton";
import { jobListQuery } from "@/lib/queries/job-queries";
import { formatNumber } from "@/lib/formatUtil";
import {
  validApplicationDate,
  type ApplicationRangeMode,
} from "@/lib/jobs/application-dates";
import { ApplicationFlow } from "./application-flow";
import { ApplicationDateFilter } from "./application-date-filter";
import { JobCard } from "./job-card";
import { JobEditor } from "./job-editor";

import { JobMatchWorkspace } from "./job-match-workspace";
const noJobs: Job[] = [];
const applicationsPerPage = 10;

export const JobsWorkspace = () => {
  const params = useSearchParams();
  const match = params.get("tab") !== "tracker";
  const [visited, setVisited] = useState(match);
  const [protectedDraft, setProtectedDraft] = useState(false);
  const [selection, setSelection] = useState<{
    id: string;
    choice?: ResumeAttachment;
  }>();
  const archived = params.get("view") === "archive";
  const rangeParam = params.get("range");
  const mode: ApplicationRangeMode =
    rangeParam === "month" || rangeParam === "custom" ? rangeParam : "all";
  const from = mode === "all" ? "" : validApplicationDate(params.get("from"));
  const to = mode === "all" ? "" : validApplicationDate(params.get("to"));
  const undatedOnly = params.get("undated") === "true";
  const invalidRange = Boolean(from && to && from > to);
  const [editor, setEditor] = useState<{ job?: Job } | null>(null);
  const [search, setSearch] = useState("");
  const [selectedStage, setSelectedStage] = useState<string | null>(null);
  const jobs = useQuery(jobListQuery("all"));
  const all = jobs.data ?? noJobs;
  const cohort = useMemo(
    () => (invalidRange ? [] : filterApplicationDates(all, from, to)),
    [all, from, to, invalidRange],
  );
  const flow = useMemo(() => buildApplicationFlow(cohort), [cohort]);
  const selected = flow.nodes.find((node) => node.id === selectedStage);
  const applicationIds = selected ? new Set(selected.applicationIds) : null;
  const matching = cohort.filter(
    (job) =>
      (!applicationIds || applicationIds.has(job.id)) &&
      (!undatedOnly || (!job.appliedOn && job.status !== "saved")) &&
      `${job.company} ${job.role}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const rows = matching.filter((job) => job.archived === archived);
  const pageCount = Math.max(1, Math.ceil(rows.length / applicationsPerPage));
  const requestedPage = Number(params.get("page") ?? 1);
  const page = Math.min(
    pageCount,
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1,
  );
  useEffect(() => {
    if (!jobs.data || requestedPage === page) return;
    const live = new URLSearchParams(window.location.search);
    if (live.toString() !== params.toString()) return;
    if (page === 1) live.delete("page");
    else live.set("page", String(page));
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${live.size ? `?${live}` : ""}`,
    );
  }, [jobs.data, page, requestedPage, params]);
  const firstRow = (page - 1) * applicationsPerPage;
  const visibleRows = rows.slice(firstRow, firstRow + applicationsPerPage);
  const unknownDates = all.filter(
    (job) => job.status !== "saved" && !job.appliedOn,
  ).length;
  const paths = cohort.map(applicationPath);
  const totals = [
    { label: "Applied", value: flow.total },
    {
      label: "Interviewed",
      value: paths.filter((path) =>
        path.some((stage) => stage.startsWith("interview:")),
      ).length,
    },
    {
      label: "Offers",
      value: paths.filter((path) => path.includes("offer")).length,
    },
    {
      label: "Rejected",
      value: cohort.filter((job) => job.status === "rejected").length,
    },
  ];
  const filters = useRef<HTMLDivElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const savedFocus = useRef<string | null>(null);
  const selectedJob = params.get("job");
  useEffect(() => {
    if (!selectedJob || savedFocus.current !== selectedJob || !match) return;
    savedFocus.current = null;
    document.getElementById("job-match-details")?.focus();
  }, [selectedJob, match]);
  const setParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search);
    if (!("page" in updates) && !("tab" in updates) && !("job" in updates))
      next.delete("page");
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${next.size ? `?${next}` : ""}`,
    );
  };
  const openEditor = (trigger: HTMLButtonElement, job?: Job) => {
    dialogTrigger.current = trigger;
    setEditor({ job });
  };
  const changePage = (nextPage: number) => {
    setParams({ page: String(nextPage) });
    requestAnimationFrame(() => {
      listHeading.current?.scrollIntoView({ block: "start" });
      listHeading.current?.focus({ preventScroll: true });
    });
  };
  const closeDialog = (matchId?: string) => {
    setEditor(null);
    if (matchId) {
      setVisited(true);
      setParams({ tab: "match", job: matchId });
      requestAnimationFrame(() =>
        document.getElementById("jobs-match")?.focus(),
      );
      return;
    }
    requestAnimationFrame(() => {
      if (dialogTrigger.current?.isConnected) dialogTrigger.current.focus();
      else
        filters.current
          ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
          ?.focus();
    });
  };
  return (
    <WorkspaceShell active="jobs">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">Jobs</h1>
          <p className="text-sm text-muted">
            {match
              ? "Compare CVs, tailor your application and create a cover letter."
              : "Track applications, interview progress and outcomes by date."}
          </p>
        </div>
        {!match && (
          <ActionButton
            variant="primary"
            className="max-sm:w-full"
            onClick={(event) => openEditor(event.currentTarget)}
          >
            <LuPlus aria-hidden="true" className="size-4" />
            Add application
          </ActionButton>
        )}
      </header>
      <div
        role="group"
        aria-label="Jobs views"
        className="flex gap-1 border-b border-line pb-2"
      >
        {(
          [
            ["Tailor CV & Cover Letter", LuSparkles, true],
            ["Application Tracker", LuListChecks, false],
          ] as const
        ).map(([label, Icon, isMatch]) => (
          <button
            type="button"
            id={isMatch ? "jobs-match" : "jobs-tracker"}
            key={label}
            aria-description={
              isMatch && !match && protectedDraft ? "In progress" : undefined
            }
            aria-pressed={match === isMatch}
            onClick={() => {
              setVisited(true);
              setParams({ tab: isMatch ? "match" : "tracker" });
            }}
            className="pressable-action inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-semibold text-muted hover:bg-paper aria-pressed:bg-accent-soft aria-pressed:text-accent sm:flex-none sm:px-3"
          >
            <Icon
              aria-hidden="true"
              className="hidden size-4 shrink-0 sm:block"
            />
            {label}
            {isMatch && !match && protectedDraft && (
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-accent"
              />
            )}
          </button>
        ))}
      </div>
      {(visited || match) && (
        <div hidden={!match} className="motion-content min-w-0">
          <JobMatchWorkspace
            initialChoice={
              selection?.id === params.get("job") ? selection.choice : undefined
            }
            key={params.get("job") ?? "new"}
            jobs={all}
            selected={params.get("job") ?? ""}
            onSelect={(job, choice, created) => {
              savedFocus.current = created ? job : null;
              setSelection({ id: job, choice });
              setParams({ job });
            }}
            onProtected={setProtectedDraft}
            loading={jobs.isPending}
            failed={jobs.isError}
            retry={() => void jobs.refetch()}
          />
        </div>
      )}
      {!match && (
        <>
          <ApplicationDateFilter
            mode={mode}
            from={from}
            to={to}
            onChange={(next, start, end) => {
              setSelectedStage(null);
              setParams({
                range: next === "all" ? null : next,
                from: start || null,
                to: end || null,
                undated: null,
              });
            }}
          />
          {invalidRange && (
            <InlineAlert>
              The From date must be on or before the To date.
            </InlineAlert>
          )}
          {jobs.isError && (
            <InlineAlert>
              {jobs.data
                ? "Couldn’t refresh applications. Your saved data is still shown. Use Refresh to try again."
                : "Couldn’t load applications. Use Refresh to try again."}
            </InlineAlert>
          )}
          {jobs.isPending ? (
            <JobsOverviewSkeleton />
          ) : (
            !invalidRange &&
            jobs.data && (
              <>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
                  {totals.map(({ label, value }) => (
                    <div
                      key={label}
                      className="flex flex-col gap-1 border-l border-line pl-4"
                    >
                      <dt className="text-xs font-medium text-muted">
                        {label}
                      </dt>
                      <dd className="text-3xl leading-tight font-semibold tracking-tight tabular-nums">
                        {formatNumber(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
                {unknownDates > 0 && mode !== "all" && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                    <p>
                      {formatNumber(unknownDates)}{" "}
                      {unknownDates === 1
                        ? "application has"
                        : "applications have"}{" "}
                      no date and {unknownDates === 1 ? "is" : "are"} outside
                      this range.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStage(null);
                        setParams({
                          range: null,
                          from: null,
                          to: null,
                          undated: "true",
                        });
                        requestAnimationFrame(() =>
                          listHeading.current?.focus(),
                        );
                      }}
                      className="pressable-action min-h-11 rounded-lg px-2 font-medium text-accent hover:bg-accent-soft"
                    >
                      Show undated
                    </button>
                  </div>
                )}
                <ApplicationFlow
                  flow={flow}
                  selected={selected?.id ?? null}
                  onSelect={(stage) => {
                    setSelectedStage(stage);
                    setParams({ page: null });
                  }}
                />
              </>
            )
          )}
          <section
            aria-labelledby="application-list"
            className="flex min-w-0 flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2
                  ref={listHeading}
                  id="application-list"
                  tabIndex={-1}
                  className="scroll-mt-4 text-lg font-semibold"
                >
                  {undatedOnly
                    ? "Undated applications"
                    : selected
                      ? `Reached ${selected.label.toLowerCase()}`
                      : "Applications"}
                </h2>
                {jobs.data && (
                  <p role="status" className="text-xs text-muted">
                    {formatNumber(rows.length)}{" "}
                    {rows.length === 1 ? "role" : "roles"}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Refresh applications"
                disabled={jobs.isFetching}
                aria-busy={jobs.isFetching}
                onClick={() => void jobs.refetch()}
                className="pressable-action inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted hover:bg-paper disabled:opacity-60"
              >
                <LuRefreshCw
                  aria-hidden="true"
                  className={
                    jobs.isFetching
                      ? "size-4 animate-spin motion-reduce:animate-none"
                      : "size-4"
                  }
                />
                Refresh
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                ref={filters}
                role="group"
                aria-label="Application archive"
                className="flex gap-1"
              >
                <button
                  type="button"
                  aria-pressed={!archived}
                  onClick={() => setParams({ view: null })}
                  className="pressable-action min-h-11 rounded-lg px-3 text-sm font-medium text-muted aria-pressed:bg-accent-soft aria-pressed:text-accent"
                >
                  Active ·{" "}
                  {formatNumber(matching.filter((job) => !job.archived).length)}
                </button>
                <button
                  type="button"
                  aria-pressed={archived}
                  onClick={() => setParams({ view: "archive" })}
                  className="pressable-action min-h-11 rounded-lg px-3 text-sm font-medium text-muted aria-pressed:bg-accent-soft aria-pressed:text-accent"
                >
                  Archived ·{" "}
                  {formatNumber(matching.filter((job) => job.archived).length)}
                </button>
              </div>
              <label className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-line bg-paper px-3 sm:w-64">
                <LuSearch
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted"
                />
                <input
                  type="search"
                  aria-label="Search applications"
                  placeholder="Search role or company"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setParams({ page: null });
                  }}
                  className="min-h-10 min-w-0 flex-1 bg-transparent text-base md:text-sm"
                />
              </label>
            </div>
            {(undatedOnly || selected) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedStage(null);
                  setParams({ undated: null });
                  requestAnimationFrame(() =>
                    listHeading.current?.focus({ preventScroll: true }),
                  );
                }}
                className="pressable-action inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm font-medium text-accent hover:bg-accent-soft"
              >
                <LuX aria-hidden="true" className="size-4" />
                Clear list filter
              </button>
            )}
            {jobs.data && !rows.length && !invalidRange && (
              <div className="flex flex-col gap-2 rounded-2xl border border-line bg-paper p-6">
                <h3 className="font-semibold">
                  {!all.length
                    ? "Your next opportunity starts here"
                    : "No applications to show"}
                </h3>
                <p className="text-sm leading-relaxed text-muted">
                  {!all.length
                    ? "Add a role, choose your resume and track each interview or outcome."
                    : "Try another date range, stage, search or archive view."}
                </p>
              </div>
            )}
            {jobs.isPending && <JobsListSkeleton />}
            {rows.length > 0 && (
              <MotionList className="min-w-0 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-paper">
                {visibleRows.map((job) => (
                  <JobCard
                    key={job.id}
                    job={job}
                    onEdit={(trigger) => openEditor(trigger, job)}
                    onArchived={() =>
                      requestAnimationFrame(() =>
                        filters.current
                          ?.querySelector<HTMLButtonElement>(
                            '[aria-pressed="true"]',
                          )
                          ?.focus(),
                      )
                    }
                  />
                ))}
              </MotionList>
            )}
            {rows.length > 0 && (
              <nav
                aria-label="Application pages"
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <p className="text-xs text-muted tabular-nums">
                  {formatNumber(firstRow + 1)}–
                  {formatNumber(
                    Math.min(firstRow + applicationsPerPage, rows.length),
                  )}
                  {" of "}
                  {formatNumber(rows.length)} applications
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page === 1}
                    onClick={() => changePage(page - 1)}
                    className="pressable-action min-h-11 rounded-lg px-3 text-sm font-medium text-muted hover:bg-paper disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="text-xs text-muted tabular-nums">
                    {formatNumber(page)} / {formatNumber(pageCount)}
                  </span>
                  <button
                    type="button"
                    disabled={page === pageCount}
                    onClick={() => changePage(page + 1)}
                    className="pressable-action min-h-11 rounded-lg px-3 text-sm font-medium text-muted hover:bg-paper disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </nav>
            )}
          </section>
          {jobs.isRefetching && (
            <p role="status" className="sr-only">
              Refreshing applications…
            </p>
          )}
        </>
      )}{" "}
      {editor && (
        <JobEditor
          job={editor.job}
          canMatch={!protectedDraft}
          onClose={closeDialog}
        />
      )}
    </WorkspaceShell>
  );
};
