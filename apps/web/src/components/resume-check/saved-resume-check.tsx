"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ResumeCheck } from "@/components/resumes/resume-check";
import { ActionLink } from "@/components/ui/action-button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { RetryNotice } from "@/components/ui/retry-notice";
import { savedResumeQuery } from "@/lib/queries/resume-queries";
import { queryKeys } from "@/lib/queries/query-keys";
import { formatResumeDetails } from "@/lib/formatUtil";

interface SavedResumeCheckProps {
  id: string;
}

export const SavedResumeCheck = ({ id }: SavedResumeCheckProps) => {
  const client = useQueryClient();
  const router = useRouter();
  const query = useQuery(savedResumeQuery(id));
  const [notice, setNotice] = useState("");
  const resume = query.data;
  if (!resume)
    return query.isError ? (
      <RetryNotice
        message="Couldn’t open this resume. It may have been deleted."
        actionLabel="Try again"
        onRetry={() => void query.refetch()}
      />
    ) : (
      <div
        role="status"
        className="h-48 animate-pulse rounded-2xl bg-paper motion-reduce:animate-none"
      >
        <span className="sr-only">Loading resume…</span>
      </div>
    );
  const documentKey = JSON.stringify(resume.document);
  const beforeRun = async () => {
    const latest = await client.fetchQuery({
      ...savedResumeQuery(id),
      staleTime: 0,
    });
    if (latest.draftRevision !== resume.draftRevision) {
      setNotice(
        "This resume changed. The latest saved version is now loaded; review it before running a check.",
      );
      return null;
    }
    return latest.draftRevision;
  };
  return (
    <section
      aria-label={`Check ${resume.title}`}
      className="flex min-w-0 flex-col gap-5 rounded-2xl border border-line bg-paper p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-lg font-semibold wrap-anywhere">
            {resume.title}
          </h2>
          <p className="text-xs text-muted">
            {formatResumeDetails(
              resume.paper,
              resume.templateName,
              resume.pageCount,
            )}{" "}
            · Revision {resume.draftRevision}
            {resume.locked ? " · Locked" : ""}
          </p>
        </div>
        <ActionLink href={`/resumes/${id}`}>Open editor</ActionLink>
      </div>
      {query.isError && (
        <RetryNotice
          message="Couldn’t refresh this resume. The last saved version remains visible."
          actionLabel="Refresh"
          onRetry={() => void query.refetch()}
        />
      )}
      {notice && <InlineAlert>{notice}</InlineAlert>}
      <ResumeCheck
        standalone
        resumeId={id}
        documentKey={documentKey}
        savedDocumentKey={documentKey}
        dirty={false}
        locked={resume.locked}
        savedRevision={resume.draftRevision}
        beforeRun={beforeRun}
        onConflict={() => {
          setNotice(
            "This resume changed. Refresh its saved version and try again.",
          );
          void query.refetch();
        }}
        onLocate={(anchor) => {
          const params = new URLSearchParams({
            section: anchor.section,
            field: anchor.field,
          });
          if (anchor.entryId) params.set("entry", anchor.entryId);
          if (anchor.section === "design") params.set("tab", "design");
          router.push(`/resumes/${id}?${params}`);
        }}
        onApplied={(saved) => {
          client.setQueryData(queryKeys.savedResume(id), saved);
        }}
      />
    </section>
  );
};
