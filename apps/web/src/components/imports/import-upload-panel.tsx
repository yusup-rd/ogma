import type { ChangeEvent, DragEvent } from "react";
import { LuFileText, LuLoaderCircle, LuUpload } from "react-icons/lu";

interface ImportUploadPanelProps {
  fileInputId: string;
  busy: boolean;
  dragging: boolean;
  fileName: string;
  variant?: "default" | "compact";
  uploadedFileName?: string;
  onDraggingChange: (dragging: boolean) => void;
  onFile: (file: File) => void;
}

const ImportUploadPanel = ({
  fileInputId,
  busy,
  dragging,
  fileName,
  variant = "default",
  uploadedFileName,
  onDraggingChange,
  onFile,
}: ImportUploadPanelProps) => {
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (file) onFile(file);
    event.currentTarget.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    onDraggingChange(false);
    const file = event.dataTransfer.files[0];
    if (file && !busy) onFile(file);
  };

  return (
    <section
      aria-label="Upload resume"
      onDragOver={(event) => {
        event.preventDefault();
        if (!busy) onDraggingChange(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          onDraggingChange(false);
      }}
      onDrop={handleDrop}
      data-dragging={dragging}
      className={
        "w-full min-w-0 border border-line bg-paper data-[dragging=true]:border-accent data-[dragging=true]:bg-accent-soft " +
        (variant === "compact"
          ? "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-4 rounded-2xl p-5 sm:min-h-36 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
          : "mx-auto flex max-w-3xl flex-col items-center rounded-3xl px-6 py-16 text-center shadow-sm sm:py-24")
      }
    >
      <div
        className={
          variant === "compact"
            ? "grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"
            : "mb-6 grid size-16 place-items-center rounded-2xl border border-line bg-canvas text-accent"
        }
      >
        {busy ? (
          <LuLoaderCircle
            aria-hidden="true"
            className={`${variant === "compact" ? "size-5" : "size-7"} animate-spin motion-reduce:animate-none`}
          />
        ) : (
          <LuFileText
            aria-hidden="true"
            className={variant === "compact" ? "size-5" : "size-7"}
          />
        )}
      </div>
      <div
        className={
          variant === "compact"
            ? "flex min-w-0 flex-col gap-1"
            : "flex flex-col items-center gap-2"
        }
      >
        <h2
          className={
            variant === "compact"
              ? "text-sm font-semibold"
              : "text-xl font-semibold tracking-tight"
          }
        >
          {busy
            ? "Reading your resume…"
            : uploadedFileName
              ? "Uploaded resume"
              : variant === "compact"
                ? "Upload a resume"
                : "Start with the resume you have"}
        </h2>
        <p
          role={busy || uploadedFileName ? "status" : undefined}
          title={busy ? fileName : uploadedFileName}
          className={
            variant === "compact"
              ? "truncate text-sm text-muted"
              : "max-w-sm text-sm leading-relaxed text-muted"
          }
        >
          {busy
            ? fileName
            : uploadedFileName ||
              (variant === "compact"
                ? "Drop your file here."
                : "Drop a PDF or Word document here.")}
        </p>
        {variant === "compact" && (
          <p className="text-xs text-muted">PDF or DOCX · Up to 1 MB</p>
        )}
      </div>
      <input
        id={fileInputId}
        type="file"
        accept=".pdf,.docx"
        disabled={busy}
        className="peer sr-only"
        onChange={handleChange}
      />
      <label
        htmlFor={fileInputId}
        aria-disabled={busy}
        className={
          "pressable-action inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-accent hover:bg-accent-hover aria-disabled:pointer-events-none aria-disabled:opacity-50 " +
          (variant === "compact" ? "col-span-2 sm:col-span-1" : "mt-7")
        }
      >
        <LuUpload aria-hidden="true" className="size-4" />
        {uploadedFileName ? "Choose another file" : "Choose a file"}
      </label>
      {variant === "default" && (
        <p className="mt-4 text-xs text-muted">PDF or DOCX · Up to 1 MB</p>
      )}
    </section>
  );
};

export { ImportUploadPanel };
