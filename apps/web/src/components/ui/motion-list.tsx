"use client";
import { motionDuration } from "@/lib/motion";

import {
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react";

interface MotionListProps extends Omit<ComponentProps<"ul">, "ref"> {
  children: ReactNode;
}

/** Preserve the position of surviving rows when an acknowledged write changes a list. */
export const MotionList = ({ className, ...props }: MotionListProps) => {
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const positions = new Map<HTMLElement, number>();
    const animations = new Map<HTMLElement, Animation>();
    const top = (row: HTMLElement) => row.offsetTop - element.offsetTop;
    const rows = () =>
      Array.from(element.children).filter(
        (child): child is HTMLElement => child instanceof HTMLElement,
      );
    const remember = () => {
      if (!element.isConnected) return;
      for (const row of rows()) positions.set(row, top(row));
    };
    // Read layout only: keep snapshots current while disclosures change row size.
    const resize = new ResizeObserver(remember);
    for (const row of rows()) resize.observe(row, { box: "border-box" });
    remember();
    const observer = new MutationObserver((records) => {
      if (!records.some((record) => record.target === element)) {
        remember();
        return;
      }
      const style = getComputedStyle(element);
      const duration = motionDuration(element, "--motion-panel");
      for (const row of rows()) {
        const previous = positions.get(row);
        if (previous === undefined) resize.observe(row, { box: "border-box" });
        const next = top(row);
        const running = animations.get(row);
        // Continue from the visible position if another write arrives mid-flight.
        const translate = getComputedStyle(row).translate.split(" ");
        const currentOffset = Number.parseFloat(translate[1] ?? "0") || 0;
        running?.cancel();
        if (previous !== undefined && duration > 0) {
          const delta = previous - next + currentOffset;
          if (Math.abs(delta) > 1) {
            const animation = row.animate(
              [{ translate: `0 ${delta}px` }, { translate: "0 0" }],
              { duration, easing: style.getPropertyValue("--ease-out").trim() },
            );
            animations.set(row, animation);
            animation.onfinish = () => {
              if (animations.get(row) === animation) animations.delete(row);
            };
          }
        }
        positions.set(row, next);
      }
      for (const row of positions.keys()) {
        if (row.parentElement !== element) {
          resize.unobserve(row);
          positions.delete(row);
          animations.get(row)?.cancel();
          animations.delete(row);
        }
      }
    });
    observer.observe(element, { childList: true, subtree: true });
    // Also capture changes that do not resize a row, such as spacing or fonts.
    element.addEventListener("pointerdown", remember, true);
    element.addEventListener("transitionend", remember, true);
    element.addEventListener("load", remember, true);
    window.addEventListener("resize", remember);
    void document.fonts.ready.then(remember);
    const stop = () => {
      for (const animation of animations.values()) animation.cancel();
      animations.clear();
    };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onPreference = () => {
      if (reduced.matches) stop();
    };
    document.addEventListener("keydown", stop, true);
    reduced.addEventListener("change", onPreference);
    return () => {
      observer.disconnect();
      resize.disconnect();
      element.removeEventListener("pointerdown", remember, true);
      element.removeEventListener("transitionend", remember, true);
      element.removeEventListener("load", remember, true);
      window.removeEventListener("resize", remember);
      stop();
      document.removeEventListener("keydown", stop, true);
      reduced.removeEventListener("change", onPreference);
    };
  }, []);
  return (
    <ul {...props} ref={list} className={`motion-list ${className ?? ""}`} />
  );
};
