import type { ImportReview } from "@ogma/contracts/resume-import";
import {
  LuCircleAlert,
  LuFileCheck2,
  LuFileText,
  LuLink,
} from "react-icons/lu";
import { Disclosure } from "@/components/ui/disclosure";
import { formatPageCount } from "@/lib/formatUtil";

interface ImportSourcePanelProps {
  fileName: string;
  review: ImportReview;
}

const ImportSourcePanel = ({ fileName, review }: ImportSourcePanelProps) => {
  return (
    <aside
      aria-label="Import source"
      className="order-1 flex min-w-0 flex-col gap-4 xl:sticky xl:top-6 xl:order-2"
    >
      <div className="overflow-hidden rounded-2xl border border-line bg-paper">
        <div className="flex items-center gap-3 p-4">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <LuFileCheck2 aria-hidden="true" className="size-5" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold" title={fileName}>
              {fileName}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {review.pageCount
                ? formatPageCount(review.pageCount) + " · "
                : ""}
              Ready to review
            </p>
          </div>
        </div>
        <Disclosure
          variant="plain"
          className="border-t border-line"
          contentClassName="p-0"
          title={
            <span className="inline-flex items-center gap-2">
              <LuFileText aria-hidden="true" className="size-4 text-muted" />
              Extracted text
            </span>
          }
        >
          <div className="max-h-96 overflow-auto px-4 py-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
            {review.text || "No selectable text found."}
          </div>
        </Disclosure>
        {review.links.length > 0 && (
          <Disclosure
            variant="plain"
            className="border-t border-line"
            contentClassName="p-0"
            title={
              <span className="inline-flex items-center gap-2">
                <LuLink aria-hidden="true" className="size-4 text-muted" />
                Link destinations
              </span>
            }
          >
            <ul className="flex max-h-80 flex-col gap-4 overflow-auto p-4 text-sm">
              {review.links.map((link, index) => (
                <li
                  key={`${link.url}:${index}`}
                  className="flex flex-col gap-1 wrap-anywhere"
                >
                  <span className="font-medium">{link.label || "Link"}</span>
                  <span className="text-xs leading-relaxed text-muted">
                    {link.url}
                  </span>
                </li>
              ))}
            </ul>
          </Disclosure>
        )}
      </div>
      {review.unmapped && (
        <Disclosure
          defaultOpen
          className="border-accent/20"
          contentClassName="p-0"
          title={
            <span className="inline-flex items-center gap-2 text-accent">
              <LuCircleAlert aria-hidden="true" className="size-4 shrink-0" />
              Needs your attention
            </span>
          }
        >
          <div className="flex flex-col gap-3 p-4">
            <p className="text-sm text-muted">
              Place this text in the right section.
            </p>
            <div className="max-h-80 overflow-auto text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
              {review.unmapped}
            </div>
          </div>
        </Disclosure>
      )}
    </aside>
  );
};

export { ImportSourcePanel };
