import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

import { ChartTooltip, useChartTooltip } from "./Tooltip";

export interface StackSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface StackRow {
  id: string;
  label: ReactNode;
  /** Plain-text name for tooltips. */
  name: string;
  segments: StackSegment[];
  /** Value shown past the bar end, e.g. "75%". */
  endLabel: string;
}

/**
 * 100%-stacked horizontal bars (part-to-whole per row). 12px thick, 2px surface gaps
 * between segments, square at the baseline and a 4px rounded data end.
 */
export function StackedBars({ rows, unit = "tasks" }: { rows: StackRow[]; unit?: string }) {
  const { containerRef, tooltip, showAtPointer, showAtElement, hide } = useChartTooltip<HTMLDivElement>();

  return (
    <div ref={containerRef} className="relative" onPointerLeave={hide}>
      <ul className="space-y-3.5">
        {rows.map((row) => {
          const total = row.segments.reduce((n, s) => n + s.value, 0);
          const visible = row.segments.filter((s) => s.value > 0);
          return (
            <li key={row.id} className="grid grid-cols-[minmax(0,9rem)_1fr_2.75rem] items-center gap-3 sm:grid-cols-[minmax(0,12rem)_1fr_3rem]">
              <div className="min-w-0">{row.label}</div>
              <div className="flex h-3 gap-[2px]" role="img" aria-label={`${row.name}: ${visible.map((s) => `${s.value} ${s.label}`).join(", ")}`}>
                {total === 0 ? (
                  <div className="h-full w-full rounded-r-[4px] bg-slate-100" />
                ) : (
                  visible.map((seg, i) => {
                    const pct = Math.round((seg.value / total) * 100);
                    const rows = [{ label: seg.label, value: `${seg.value} ${unit} · ${pct}%`, color: seg.color }];
                    return (
                      <div
                        key={seg.key}
                        tabIndex={0}
                        aria-label={`${row.name}, ${seg.label}: ${seg.value}`}
                        onPointerMove={(e) => showAtPointer(e, row.name, rows)}
                        onFocus={(e) => showAtElement(e.currentTarget, row.name, rows)}
                        onBlur={hide}
                        className={cn(
                          "h-full min-w-[3px] transition-[filter] outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-1",
                          i === visible.length - 1 && "rounded-r-[4px]",
                        )}
                        style={{ flexGrow: seg.value, flexBasis: 0, background: seg.color }}
                      />
                    );
                  })
                )}
              </div>
              <span className="text-right text-xs font-medium text-slate-600 tabular-nums">{row.endLabel}</span>
            </li>
          );
        })}
      </ul>
      <ChartTooltip tooltip={tooltip} containerWidth={containerRef.current?.clientWidth} />
    </div>
  );
}
