"use client";
import { MotionList } from "@/components/ui/motion-list";
import { notifyAfterNavigation } from "@/lib/notifications/navigation";

import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  libraryListQuery,
  cacheLibraryEntry,
  removeCachedLibraryEntry,
} from "@/lib/queries/library-queries";
import { cacheResumeSummary } from "@/lib/queries/resume-queries";
import { queryKeys } from "@/lib/queries/query-keys";
import { notify } from "@/lib/notifications/notify";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  LuArchive,
  LuArrowLeft,
  LuBriefcaseBusiness,
  LuChevronRight,
  LuLibrary,
  LuPlus,
  LuTrash2,
} from "react-icons/lu";
import {
  librarySections,
  singletonLibraryKinds,
  type LibraryEntry,
  type LibraryKind,
} from "@ogma/contracts/content-library";
import { ArchiveActionButton } from "@/components/ui/archive-action-button";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { ActionButton } from "@/components/ui/action-button";
import { RetryNotice } from "@/components/ui/retry-notice";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import {
  archiveLibraryEntry,
  deleteLibraryEntry,
  saveLibraryEntry,
  LibraryRequestError,
} from "@/lib/content-library/library-api";
import {
  libraryTitle,
  librarySubtitle,
  type LibraryValue,
} from "@/lib/content-library/library-content";
import { createResume } from "@/lib/resumes/resume-api";
import { LibraryEntryForm } from "./library-entry-form";
import { LibrarySectionSkeleton } from "@/components/skeletons/library-section-skeleton";

interface ContentLibraryProps {
  loadFailed: boolean;
  continueToResume: boolean;
}

type EditState = { id?: string; entry?: LibraryEntry };

const emptyEntries: LibraryEntry[] = [];

const kinds = Object.keys(librarySections) as LibraryKind[];
const ContentLibrary = ({
  loadFailed,
  continueToResume,
}: ContentLibraryProps) => {
  const client = useQueryClient();
  const router = useRouter();
  const [section, setSection] = useState<LibraryKind>("personal");
  const [archived, setArchived] = useState(false);
  const list = useQuery({
    ...libraryListQuery(archived),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const entries = list.data ?? emptyEntries;
  const [editor, setEditor] = useState<EditState>();
  const [editorReset, setEditorReset] = useState(0);
  const [draftEditors, setDraftEditors] = useState(
    () => new Map<string, EditState>(),
  );
  const [loadBlocked, setBlocked] = useState(loadFailed);
  const blocked = !list.data && (loadBlocked || list.isError || list.isPending);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setError] = useState("");
  const error =
    actionError ||
    (!list.data && loadFailed ? "Couldn’t load your Library." : "");
  const [drafts, setDrafts] = useState(() => new Map<string, LibraryValue>());
  const createIds = useRef(new Map<string, string>());
  const resumeId = useRef<string | undefined>(undefined);
  const rows = useMemo(
    () => entries.filter((entry) => entry.content.kind === section),
    [entries, section],
  );
  const singleton = singletonLibraryKinds.includes(section);
  const activeEditor = useMemo(() => {
    if (archived || blocked) return undefined;
    const candidate =
      editor ??
      (singleton || !rows.length
        ? { id: rows[0]?.id, entry: rows[0] }
        : undefined);
    if (!candidate) return undefined;
    const recovery = draftEditors.get(
      `${section}:${candidate.entry?.id ?? "new"}`,
    );
    const singletonRecovery =
      !editor && singleton
        ? [...draftEditors].find(([key]) => key.startsWith(`${section}:`))?.[1]
        : undefined;
    return recovery ?? singletonRecovery ?? candidate;
  }, [archived, blocked, editor, singleton, rows, draftEditors, section]);
  const draftKey =
    section +
    ":" +
    (activeEditor?.entry
      ? activeEditor.entry.id + ":" + activeEditor.entry.revision
      : "new");
  const rememberDraft = useCallback(
    (draft: LibraryValue | undefined) => {
      if (activeEditor)
        setDraftEditors((current) => {
          const key = `${section}:${activeEditor.entry?.id ?? "new"}`;
          if (draft ? current.get(key) === activeEditor : !current.has(key))
            return current;
          const next = new Map(current);
          if (draft) next.set(key, activeEditor);
          else next.delete(key);
          return next;
        });
      setDrafts((current) => {
        if (current.get(draftKey) === draft) return current;
        const next = new Map(current);
        if (draft) next.set(draftKey, draft);
        else next.delete(draftKey);
        return next;
      });
    },
    [draftKey, activeEditor, section],
  );
  const sectionTitle = librarySections[section].label;
  const locked = busy || saving;

  const selectSection = (kind: LibraryKind) => {
    setSection(kind);
    setEditor(undefined);
  };

  const openLibrary = async (showArchived: boolean) => {
    setBusy(true);
    setError("");
    try {
      if (showArchived === archived)
        await client.invalidateQueries({
          queryKey: queryKeys.libraryList(showArchived),
          refetchType: "none",
        });
      await client.fetchQuery(libraryListQuery(showArchived));
      setArchived(showArchived);
      setBlocked(false);
      setEditor(undefined);
    } catch {
      setError("Couldn’t load your Library. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const startResume = async () => {
    setBusy(true);
    setError("");
    resumeId.current ??= crypto.randomUUID();
    try {
      const resume = await createResume({
        id: resumeId.current,
        title: "Untitled resume",
      });
      notifyAfterNavigation("Resume created.");
      await cacheResumeSummary(client, resume);
      router.push(`/resumes/${resume.id}`);
    } catch {
      notify.error("Couldn’t create a resume. Try again.");
      setBusy(false);
    }
  };

  const discardAndReloadSection = async () => {
    setBusy(true);
    try {
      const queryKey = queryKeys.libraryList(false);
      await client.cancelQueries({ queryKey });
      await client.invalidateQueries({ queryKey, refetchType: "none" });
      const fresh = await client.fetchQuery(libraryListQuery(false));
      const prefix = `${section}:`;
      setDraftEditors(
        (current) =>
          new Map([...current].filter(([key]) => !key.startsWith(prefix))),
      );
      setDrafts(
        (current) =>
          new Map([...current].filter(([key]) => !key.startsWith(prefix))),
      );
      for (const key of createIds.current.keys()) {
        if (key.startsWith(prefix)) createIds.current.delete(key);
      }
      const entry = fresh.find(({ content }) => content.kind === section);
      setEditor(entry ? { id: entry.id, entry } : undefined);
      setEditorReset((current) => current + 1);
      setBlocked(false);
      setError("");
      notify.success("Loaded the saved section.");
    } catch {
      throw new Error(
        "Couldn’t reload this section. Your unsaved edits are still here. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <WorkspaceShell active="library">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Content library
          </h1>
          <p className="mt-2 text-sm text-muted">
            Store reusable details for your resumes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 empty:hidden">
          {continueToResume && !archived && entries.length > 0 && (
            <ActionButton
              variant="secondary"
              type="button"
              disabled={locked}
              onClick={() => void startResume()}
            >
              Continue to new resume
            </ActionButton>
          )}
          {!archived && !singleton && rows.length > 0 && (
            <ActionButton
              variant="primary"
              type="button"
              disabled={locked || blocked || Boolean(editor && !editor.entry)}
              onClick={() => setEditor({ id: crypto.randomUUID() })}
            >
              <LuPlus aria-hidden="true" className="size-4" />
              Add another
            </ActionButton>
          )}
        </div>
      </header>
      {(error || list.isError) && (
        <RetryNotice
          message={error || "Couldn’t refresh your Library. Try again."}
          actionLabel="Reload Library"
          disabled={locked}
          onRetry={() => void openLibrary(archived)}
        />
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-1.5 lg:hidden">
          <span className="text-sm font-medium">Library section</span>
          <DropdownSelect
            ariaLabel="Library section"
            value={section}
            disabled={locked}
            triggerClassName="min-h-11"
            options={kinds.map((value) => ({
              value,
              label: librarySections[value].label,
            }))}
            onValueChange={(value) => {
              const kind = kinds.find((item) => item === value);
              if (kind) selectSection(kind);
            }}
          />
        </div>
        <nav
          aria-label="Library sections"
          className="hidden rounded-2xl border border-line bg-paper p-2 lg:block"
        >
          <p className="px-2 pt-2 pb-3 text-xs font-semibold text-muted">
            Sections
          </p>
          <ul className="flex flex-wrap gap-1 lg:flex-col">
            {kinds.map((kind) => (
              <li key={kind}>
                <button
                  type="button"
                  aria-pressed={kind === section}
                  disabled={locked}
                  className="min-h-10 w-full rounded-lg px-3 text-left text-sm font-semibold hover:bg-canvas aria-pressed:bg-accent-soft aria-pressed:text-accent"
                  onClick={() => selectSection(kind)}
                >
                  {librarySections[kind].label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <section
          aria-labelledby="library-section-heading"
          className="motion-content min-w-0 rounded-2xl border border-line bg-paper p-4 sm:p-6"
        >
          <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                id="library-section-heading"
                tabIndex={-1}
                className="text-2xl font-semibold tracking-tight"
              >
                {archived ? sectionTitle + " archive" : sectionTitle}
              </h2>
              {!blocked && (archived || (!singleton && rows.length > 0)) && (
                <p className="mt-2 text-sm text-muted">
                  {rows.length} {archived ? "archived " : ""}
                  {rows.length === 1 ? "entry" : "entries"}
                </p>
              )}
            </div>
            <ActionButton
              variant="secondary"
              type="button"
              disabled={locked}
              onClick={() => void openLibrary(!archived)}
            >
              {archived ? (
                <LuArrowLeft aria-hidden="true" className="size-4" />
              ) : (
                <LuArchive aria-hidden="true" className="size-4" />
              )}
              {archived ? "Back to Library" : "View archive"}
            </ActionButton>
          </header>
          {list.isPending && !loadBlocked && (
            <LibrarySectionSkeleton kind={section} />
          )}
          {rows.length > 0 && (archived || !singleton) && (
            <MotionList className="flex flex-col gap-2.5">
              {rows.map((entry) => {
                const title = libraryTitle(entry.content);
                const subtitle = librarySubtitle(entry.content);
                const Icon =
                  section === "experience" ? LuBriefcaseBusiness : LuLibrary;
                return (
                  <li
                    key={entry.id}
                    className="flex min-w-0 items-center gap-2 rounded-xl border border-line p-2"
                  >
                    <button
                      type="button"
                      disabled={locked || archived}
                      aria-expanded={
                        archived ? undefined : editor?.id === entry.id
                      }
                      className="flex min-h-13 min-w-0 flex-1 items-center gap-1 rounded-lg px-1 text-left enabled:hover:bg-canvas sm:gap-3"
                      onClick={() => setEditor({ id: entry.id, entry })}
                    >
                      <span className="hidden size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent sm:grid">
                        <Icon aria-hidden="true" className="size-4" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="text-sm font-semibold wrap-anywhere">
                          {title}
                        </span>
                        {subtitle && (
                          <span className="text-xs wrap-anywhere text-muted">
                            {subtitle}
                          </span>
                        )}
                      </span>
                      {!archived && (
                        <LuChevronRight
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted"
                        />
                      )}
                    </button>
                    <ArchiveActionButton
                      iconOnly="mobile"
                      className="max-sm:size-11 max-sm:shrink-0 max-sm:p-0"
                      onRemoved={() =>
                        requestAnimationFrame(() =>
                          document
                            .getElementById("library-section-heading")
                            ?.focus(),
                        )
                      }
                      archived={entry.archived}
                      noun="Library entry"
                      subject={title}
                      disabled={locked}
                      errorTitle={(failure) =>
                        entry.archived &&
                        failure instanceof LibraryRequestError &&
                        failure.status === 409
                          ? "Reload the Library and try restoring again."
                          : undefined
                      }
                      onChange={async () => {
                        setBusy(true);
                        try {
                          const updated = await archiveLibraryEntry(entry);
                          await cacheLibraryEntry(client, updated);
                          if (editor?.id === entry.id) setEditor(undefined);
                          return async () => {
                            await cacheLibraryEntry(
                              client,
                              await archiveLibraryEntry(updated),
                            );
                          };
                        } finally {
                          setBusy(false);
                        }
                      }}
                    />
                    {archived && (
                      <ConfirmationDialog
                        trigger={
                          <ActionButton
                            variant="secondary"
                            type="button"
                            disabled={locked}
                            aria-label={"Delete entry " + title}
                          >
                            <LuTrash2 aria-hidden="true" className="size-4" />
                            Delete
                          </ActionButton>
                        }
                        title="Delete this entry permanently?"
                        description="This removes the archived entry and its Library history. Resumes and checkpoints keep their saved content."
                        confirmLabel="Delete entry"
                        destructive
                        action={async () => {
                          try {
                            await deleteLibraryEntry(entry);
                            await removeCachedLibraryEntry(client, entry.id);
                            notify.success("Entry deleted.");
                          } catch {
                            throw new Error(
                              "Couldn’t delete this entry. Reload the archive and try again.",
                            );
                          }
                        }}
                      />
                    )}
                  </li>
                );
              })}
            </MotionList>
          )}
          {!rows.length && !activeEditor && !blocked && (
            <p className="rounded-xl border border-dashed border-line px-4 py-8 text-sm text-muted">
              {archived
                ? "No archived entries in this section."
                : "No entries in this section yet."}
            </p>
          )}
          {activeEditor && (
            <LibraryEntryForm
              key={
                section +
                ":" +
                (activeEditor.id ?? "new") +
                ":" +
                (activeEditor.entry?.revision ?? 0) +
                ":" +
                editorReset
              }
              locked={busy}
              cachedDraft={drafts.get(draftKey)}
              onDraftChange={rememberDraft}
              getCreateId={() => {
                const cached = createIds.current.get(draftKey);
                if (cached) return cached;
                const id = activeEditor.id ?? crypto.randomUUID();
                createIds.current.set(draftKey, id);
                return id;
              }}
              entryId={activeEditor.id}
              initial={activeEditor.entry?.content}
              kind={section}
              title={
                !singleton && rows.length
                  ? activeEditor.entry
                    ? libraryTitle(activeEditor.entry.content)
                    : "New entry"
                  : undefined
              }
              onCancel={
                !singleton && rows.length > 0
                  ? () => {
                      rememberDraft(undefined);
                      createIds.current.delete(draftKey);
                      setEditor(undefined);
                    }
                  : undefined
              }
              actions={
                singleton ? (
                  <>
                    {drafts.has(draftKey) && (
                      <ConfirmationDialog
                        trigger={
                          <ActionButton
                            variant="secondary"
                            type="button"
                            disabled={locked}
                          >
                            Discard and reload
                          </ActionButton>
                        }
                        title={`Reload ${sectionTitle.toLowerCase()}?`}
                        description="Discard unsaved changes in this section and load its latest saved entry. Drafts in other sections are kept."
                        confirmLabel="Discard and reload"
                        action={discardAndReloadSection}
                      />
                    )}
                    {activeEditor.entry && (
                      <ArchiveActionButton
                        onRemoved={() =>
                          requestAnimationFrame(() =>
                            document
                              .getElementById("library-section-heading")
                              ?.focus(),
                          )
                        }
                        archived={false}
                        noun="Library entry"
                        subject={libraryTitle(activeEditor.entry.content)}
                        disabled={locked}
                        confirmation={
                          drafts.has(draftKey)
                            ? {
                                title: "Discard edits and archive?",
                                description:
                                  "Your unsaved edits will be discarded. The saved entry can be restored from the archive.",
                              }
                            : undefined
                        }
                        onChange={async () => {
                          setBusy(true);
                          try {
                            const entry = activeEditor.entry;
                            if (!entry) throw new Error("Entry unavailable.");
                            const updated = await archiveLibraryEntry(entry);
                            rememberDraft(undefined);
                            createIds.current.delete(draftKey);
                            await cacheLibraryEntry(client, updated);
                            setEditor(undefined);
                            return async () => {
                              await cacheLibraryEntry(
                                client,
                                await archiveLibraryEntry(updated),
                              );
                            };
                          } finally {
                            setBusy(false);
                          }
                        }}
                      />
                    )}
                  </>
                ) : undefined
              }
              onSave={async (id, content) => {
                if (busy)
                  throw new Error("Wait for the Library to finish loading.");
                setSaving(true);
                try {
                  const entry = await saveLibraryEntry(
                    id,
                    content,
                    activeEditor.entry?.revision,
                  );
                  rememberDraft(undefined);
                  createIds.current.delete(draftKey);
                  await cacheLibraryEntry(client, entry);
                  setEditor(
                    entry.archived ? undefined : { id: entry.id, entry },
                  );
                  notify.success("Saved to Library.", {
                    id: "library-saved",
                  });
                } finally {
                  setSaving(false);
                }
              }}
            />
          )}
        </section>
      </div>
    </WorkspaceShell>
  );
};

export { ContentLibrary };
