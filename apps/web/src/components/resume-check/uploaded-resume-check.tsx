"use client";

import { ResumeReviewSkeleton } from "@/components/skeletons/resume-report-skeleton";
import { useQuery } from "@tanstack/react-query";
import { ResumeCheck } from "@/components/resumes/resume-check";
import { Disclosure } from "@/components/ui/disclosure";
import { RetryNotice } from "@/components/ui/retry-notice";
import { InlineAlert } from "@/components/ui/inline-alert";
import { requestStatus } from "@/lib/queries/query-client";
import { uploadedReviewQuery } from "@/lib/queries/resume-report-queries";
import { formatPageCount } from "@/lib/formatUtil";

interface UploadedResumeCheckProps {
  id: string;
}

export const UploadedResumeCheck = ({ id }: UploadedResumeCheckProps) => {
  const query = useQuery(uploadedReviewQuery(id));
  const review = query.data;
  if (requestStatus(query.error) === 404)
    return (
      <InlineAlert>This upload has expired. Choose the file again.</InlineAlert>
    );
  if (!review)
    return query.isError ? (
      <RetryNotice
        message="Couldn’t load this upload. Try again or choose the file again."
        actionLabel="Try again"
        onRetry={() => void query.refetch()}
      />
    ) : (
      <ResumeReviewSkeleton uploaded />
    );
  return (
    <section
      aria-label={`Check ${review.name}`}
      className="flex min-w-0 flex-col gap-5 rounded-2xl border border-line bg-paper p-4 sm:p-6"
    >
      {query.isError && (
        <RetryNotice
          message="Couldn’t refresh this upload. Your previous results are still available."
          actionLabel="Try again"
          onRetry={() => void query.refetch()}
        />
      )}
      <div className="flex flex-col gap-1 border-b border-line pb-5">
        <h2 className="text-lg font-semibold wrap-anywhere">{review.name}</h2>
        <p className="text-xs text-muted">
          {review.format.toUpperCase()}
          {review.pageCount ? ` · ${formatPageCount(review.pageCount)}` : ""} ·
          Original file
        </p>
      </div>
      <Disclosure title="Review extracted text" defaultOpen>
        <p className="pb-3 text-xs leading-relaxed text-muted">
          Compare this text with your original file. Missing or reordered
          content may affect the writing review. You’ll review the exact
          passages again before sending anything to AI.
        </p>
        <div
          tabIndex={0}
          role="region"
          aria-label="Extracted resume text"
          className="max-h-64 overflow-auto text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap"
        >
          {review.text ||
            "No selectable text found. Upload a text-based PDF or DOCX to review its writing."}
        </div>
      </Disclosure>
      <Disclosure title="What this upload check can assess">
        <ul className="flex list-disc flex-col gap-2 ps-5 text-xs leading-relaxed text-muted">
          {review.warnings.map((warning, index) => (
            <li key={index}>{warning}</li>
          ))}
        </ul>
      </Disclosure>
      <p className="text-xs leading-relaxed text-muted">
        This upload and its reports are temporary for 1 hour. Nothing is added
        to Resumes or Library.
      </p>
      <ResumeCheck
        standalone
        uploadId={id}
        resumeId=""
        documentKey={id}
        savedDocumentKey={id}
        savedRevision={1}
        dirty={false}
        locked={true}
        beforeRun={async () => 1}
        onConflict={() => void query.refetch()}
        onLocate={() => {}}
        onApplied={() => {}}
      />
    </section>
  );
};
