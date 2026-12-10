"use client";

import { useId, useMemo, useRef } from "react";
import type { ApplicationFlow as ApplicationFlowModel } from "@ogma/contracts/job-progress";
import { layoutApplicationFlow } from "@/lib/jobs/application-chart";
import { formatNumber } from "@/lib/formatUtil";

interface ApplicationFlowProps {
  flow: ApplicationFlowModel;
  selected: string | null;
  onSelect: (id: string | null) => void;
}

const stageColor = (stage: string) =>
  stage === "offer" || stage === "accepted"
    ? "var(--color-success)"
    : stage === "rejected" || stage === "withdrawn" || stage === "no_response"
      ? "var(--color-status-muted)"
      : "var(--color-accent)";

export const ApplicationFlow = ({
  flow,
  selected,
  onSelect,
}: ApplicationFlowProps) => {
  const titleId = useId(),
    captionId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const chart = useRef<SVGSVGElement>(null);
  const layout = useMemo(() => layoutApplicationFlow(flow), [flow]);
  const selectedIds = useMemo(
    () =>
      new Set(
        flow.nodes.find((node) => node.id === selected)?.applicationIds ?? [],
      ),
    [flow, selected],
  );
  const labelFor = (nodeId: string) => {
    const node = flow.nodes.find((entry) => entry.id === nodeId);
    const parent = flow.links.find((link) => link.target === nodeId)?.source;
    return node &&
      ["rejected", "withdrawn", "no_response"].includes(node.stage) &&
      parent
      ? `${node.label} after ${flow.nodes.find((entry) => entry.id === parent)?.label ?? "applied"}`
      : (node?.label ?? "");
  };
  return (
    <section
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-paper p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2
            ref={heading}
            id={titleId}
            tabIndex={-1}
            className="text-base font-semibold"
          >
            Application outcomes
          </h2>
          <p id={captionId} className="text-sm leading-relaxed text-muted">
            Follow applications through the stages you’ve recorded. Select a
            stage to filter the list.
          </p>
        </div>
        {selected && (
          <button
            type="button"
            onClick={() => {
              const stage = chart.current?.querySelector<SVGGElement>(
                '[aria-pressed="true"]',
              );
              if (stage) stage.focus();
              else heading.current?.focus();
              onSelect(null);
            }}
            className="pressable-action min-h-11 rounded-lg px-3 text-sm font-semibold text-accent hover:bg-accent-soft"
          >
            Clear stage
          </button>
        )}
      </div>
      {!flow.total ? (
        <p className="py-8 text-sm text-muted">
          Your application flow will appear after you add an applied role in
          this date range.
        </p>
      ) : (
        <>
          <div
            tabIndex={0}
            role="region"
            aria-label="Scrollable application flow"
            className="min-w-0 overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-accent"
          >
            <svg
              ref={chart}
              role="group"
              aria-labelledby={titleId}
              aria-describedby={captionId}
              width={layout.width}
              height={layout.height}
              className="mx-auto block max-w-none"
              viewBox={`0 0 ${layout.width} ${layout.height}`}
            >
              {layout.links.map((link) => (
                <path
                  key={`${link.source}>${link.target}`}
                  d={link.path}
                  fill="none"
                  stroke={stageColor(link.stage)}
                  strokeOpacity={
                    selected &&
                    !link.applicationIds.some((id) => selectedIds.has(id))
                      ? 0.06
                      : 0.16
                  }
                  strokeWidth={link.width}
                >
                  <title>
                    {`${flow.nodes.find((node) => node.id === link.source)?.label ?? ""} → ${flow.nodes.find((node) => node.id === link.target)?.label ?? ""}: ${formatNumber(link.count)}`}
                  </title>
                </path>
              ))}
              {layout.nodes.map((node) => (
                <g
                  key={node.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected === node.id}
                  aria-label={`${labelFor(node.id)}: ${formatNumber(node.count)} applications, ${formatNumber(node.current)} currently here`}
                  onClick={() =>
                    onSelect(selected === node.id ? null : node.id)
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      if (!event.repeat)
                        onSelect(selected === node.id ? null : node.id);
                    }
                  }}
                  className="group cursor-pointer outline-none"
                >
                  <rect
                    x={node.x}
                    y={node.y}
                    width={12}
                    height={node.height}
                    rx={4}
                    fill={stageColor(node.stage)}
                  />
                  <rect
                    x={node.x + 18}
                    y={node.y + node.height / 2 - 22}
                    width={140}
                    height={44}
                    rx={8}
                    fill={
                      selected === node.id
                        ? "var(--color-accent-soft)"
                        : "transparent"
                    }
                    stroke="transparent"
                    className="group-hover:fill-accent-soft group-focus-visible:stroke-accent group-active:fill-accent-soft"
                  />
                  {selected === node.id && (
                    <g aria-hidden="true" pointerEvents="none">
                      <circle
                        cx={node.x + 6}
                        cy={node.y + node.height / 2}
                        r={8}
                        fill="var(--color-accent)"
                        stroke="var(--color-paper)"
                        strokeWidth={2}
                      />
                      <path
                        d={`M ${node.x + 2.5} ${node.y + node.height / 2} l 2.5 2.5 l 4.5 -5`}
                        fill="none"
                        stroke="var(--color-paper)"
                        strokeWidth={1.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  )}
                  <text
                    x={node.x + 26}
                    y={node.y + node.height / 2 - 5}
                    fill={
                      selected === node.id
                        ? "var(--color-accent)"
                        : "var(--color-ink)"
                    }
                    fontSize={13}
                    fontWeight={600}
                  >
                    {node.label} · {formatNumber(node.count)}
                  </text>
                  <text
                    x={node.x + 26}
                    y={node.y + node.height / 2 + 14}
                    fill="var(--color-muted)"
                    fontSize={11}
                  >
                    {node.current
                      ? `${formatNumber(node.current)} currently here`
                      : "Progressed"}
                  </text>
                </g>
              ))}
            </svg>
          </div>
          <p className="text-xs leading-relaxed text-muted">
            Counts follow application dates and include archived roles. Band
            thickness shows application count.
          </p>
        </>
      )}
    </section>
  );
};
