import { notify } from "@/lib/notifications/notify";
import { useEffect } from "react";
import type { EvidenceAnchor } from "@ogma/contracts/resume-report";

export function useResumeFindingFocus(
  anchor: EvidenceAnchor | null,
  screen: string,
  onFocused: () => void,
) {
  useEffect(() => {
    if (!anchor) return;
    let finished = false;
    let waitingForLayout = false;
    const locate = () => {
      if (finished || waitingForLayout) return;
      const section = Array.from(
        document.querySelectorAll<HTMLElement>("[data-editor-section]"),
      ).find((node) => node.dataset.editorSection === anchor.section);
      const scope =
        anchor.section === "design"
          ? document.querySelector<HTMLElement>("[data-design-controls]")
          : section;
      if (!scope || scope.closest("[hidden]")) return;
      const sectionToggle = scope.querySelector<HTMLButtonElement>(
        "[data-section-disclosure]",
      );
      if (sectionToggle?.getAttribute("aria-expanded") === "false") {
        sectionToggle.click();
        return;
      }
      let target = scope;
      if (anchor.entryId) {
        const entry = Array.from(
          scope.querySelectorAll<HTMLElement>("[data-editor-entry]"),
        ).find((node) => node.dataset.editorEntry === anchor.entryId);
        if (!entry) {
          finished = true;
          notify.info("This entry is no longer in your resume.");
          onFocused();
          return;
        }
        const toggle = entry.querySelector<HTMLButtonElement>(
          "button[aria-expanded]",
        );
        if (toggle?.getAttribute("aria-expanded") === "false") {
          toggle.click();
          return;
        }
        target = entry;
        if (anchor.field.startsWith("project:")) {
          target =
            Array.from(
              entry.querySelectorAll<HTMLElement>("[data-editor-project]"),
            ).find(
              (node) => node.dataset.editorProject === anchor.field.slice(8),
            ) ?? entry;
        }
      }
      const control = target.querySelector<HTMLElement>(
        anchor.field === "dates"
          ? 'input[type="month"], input[type="date"], [data-date-input]'
          : anchor.section === "summary"
            ? 'textarea[aria-label="Professional Summary"]'
            : anchor.field === "description" ||
                anchor.field.startsWith("project:")
              ? '[contenteditable="true"][role="textbox"]'
              : 'textarea, [contenteditable="true"][role="textbox"], input:not([type="checkbox"])',
      );
      if (!control || control.closest("[hidden], [inert]")) return;
      const transitions: Animation[] = [];
      for (
        let parent = control.parentElement;
        parent;
        parent = parent.parentElement
      ) {
        if (parent.classList.contains("motion-collapse"))
          transitions.push(
            ...parent
              .getAnimations()
              .filter((animation) => animation.playState === "running"),
          );
      }
      if (transitions.length) {
        waitingForLayout = true;
        void Promise.allSettled(
          transitions.map((animation) => animation.finished),
        ).then(() => {
          waitingForLayout = false;
          locate();
        });
        return;
      }
      finished = true;
      control.focus({ preventScroll: true });
      if (
        control instanceof HTMLTextAreaElement ||
        (control instanceof HTMLInputElement &&
          ["text", "search", "tel", "url", "password"].includes(control.type))
      ) {
        const start = control.value.indexOf(anchor.excerpt);
        if (start >= 0)
          control.setSelectionRange(start, start + anchor.excerpt.length);
      }
      control.scrollIntoView({ block: "center", behavior: "instant" });
      onFocused();
    };
    const observer = new MutationObserver(locate);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "inert", "aria-expanded", "contenteditable"],
    });
    locate();
    const timeout = window.setTimeout(() => {
      observer.disconnect();
      if (!finished) {
        finished = true;
        notify.info(
          "This field could not be opened. Find it in Content or Design.",
        );
        onFocused();
      }
    }, 8000);
    return () => {
      finished = true;
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [anchor, screen, onFocused]);
}
