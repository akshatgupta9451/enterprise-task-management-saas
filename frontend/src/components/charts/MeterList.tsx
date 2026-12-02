import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { CHART_COLORS } from "@/lib/taskMeta";

import { ChartTooltip, useChartTooltip, type TooltipRow } from "./Tooltip";

export interface MeterRow {
  id: string;
  label: ReactNode;
  /** Plain-text name for tooltips and screen readers. */
  name: string;
  /** 0–1 share of the full bar. */
  value: number;
  endLabel: string;
  color?: string;
  tooltip: TooltipRow[];
}

/** Light step of the series blue: the unfilled track reads as the same scale. */
const TRACK = "#cde2fb";

/**
 * Horizontal bars against a common scale: meters (with a same-ramp track) for ratios like
 * completion %, or plain bars for counts. 8px thick, rounded data end, square baseline,
 * value at the tip.
 */
export function MeterList({
  rows,
  track = true,
  color = CHART_COLORS.series1,
  labelWidth = "wide",
}: {
  rows: MeterRow[];
  track?: boolean;
  color?: string;
  /** "narrow" for short labels in a narrow card, so the bars get the room. */
  labelWidth?: "wide" | "narrow";
}) {
  const { containerRef, tooltip, showAtPointer, showAtElement, hide } = useChartTooltip<HTMLDivElement>();
  return (
    <div ref={containerRef} className="relative" onPointerLeave={hide}>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li
            key={r.id}
            className={cn(
              "grid items-center gap-3",
              labelWidth === "narrow"
                ? "grid-cols-[6.5rem_1fr_2.5rem]"
                : "grid-cols-[minmax(0,10rem)_1fr_3rem] sm:grid-cols-[minmax(0,12rem)_1fr_3.25rem]",
            )}
          >
            <div className="min-w-0">{r.label}</div>
            <div
              tabIndex={0}
              role="img"
              aria-label={`${r.name}: ${r.endLabel}`}
              onPointerMove={(e) => showAtPointer(e, r.name, r.tooltip)}
              onFocus={(e) => showAtElement(e.currentTarget, r.name, r.tooltip)}
              onBlur={hide}
              // Taller than the bar so it's easy to hover.
              className="group flex h-6 items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
            >
              <div className={cn("flex h-2 w-full", track && "rounded-r-[4px]")} style={track ? { background: TRACK } : undefined}>
                <div
                  className="h-full rounded-r-[4px] transition-[width,filter] duration-500 ease-out group-hover:brightness-110"
                  style={{ width: `${Math.max(0, Math.min(1, r.value)) * 100}%`, minWidth: r.value > 0 ? 3 : 0, background: r.color ?? color }}
                />
              </div>
            </div>
            <span className="text-right text-sm font-medium text-slate-700 tabular-nums">{r.endLabel}</span>
          </li>
        ))}
      </ul>
      <ChartTooltip tooltip={tooltip} containerWidth={containerRef.current?.clientWidth} />
    </div>
  );
}
