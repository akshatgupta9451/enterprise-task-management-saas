import { CHART_COLORS } from "@/lib/taskMeta";

import { ChartTooltip, useChartTooltip } from "./Tooltip";

export interface Column {
  key: string;
  label: string;
  value: number;
  /** Per-column color, for ordered categories on an ordinal ramp. */
  color?: string;
}

/**
 * Single-series column chart: one color for every column (or an ordinal ramp when the
 * categories are ordered), columns capped at 24px, 4px rounded caps, square at the
 * baseline, value on the cap.
 */
export function ColumnChart({
  columns,
  color = CHART_COLORS.series1,
  unit,
  height = 160,
}: {
  columns: Column[];
  color?: string;
  unit: string;
  height?: number;
}) {
  const { containerRef, tooltip, showAtPointer, showAtElement, hide } = useChartTooltip<HTMLDivElement>();
  const max = Math.max(1, ...columns.map((c) => c.value));

  return (
    <div ref={containerRef} className="relative" onPointerLeave={hide}>
      <div className="flex items-end justify-around gap-2 border-b border-slate-200" style={{ height }}>
        {columns.map((c) => {
          const rows = [{ label: unit, value: String(c.value), color: c.color ?? color }];
          return (
            <div
              key={c.key}
              tabIndex={0}
              aria-label={`${c.label}: ${c.value} ${unit}`}
              onPointerMove={(e) => showAtPointer(e, c.label, rows)}
              onFocus={(e) => showAtElement(e.currentTarget, c.label, rows)}
              onBlur={hide}
              // The hit target is the full-height column slot, wider than the bar.
              className="group flex h-full flex-1 flex-col items-center justify-end rounded-t-md outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-600"
            >
              <span className="mb-1 text-xs font-semibold text-slate-700 tabular-nums">{c.value}</span>
              <div
                className="w-full max-w-6 rounded-t-[4px] transition-[filter] group-hover:brightness-110"
                style={{ height: `${(c.value / max) * (height - 24)}px`, minHeight: c.value > 0 ? 2 : 0, background: c.color ?? color }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-around gap-2">
        {columns.map((c) => (
          <span key={c.key} className="flex-1 truncate text-center text-[11px] text-slate-500">
            {c.label}
          </span>
        ))}
      </div>
      <ChartTooltip tooltip={tooltip} containerWidth={containerRef.current?.clientWidth} />
    </div>
  );
}

/** Tiny trend line for stat tiles: de-emphasis gray, latest point in the accent. */
export function Sparkline({ values, accent = CHART_COLORS.series1, label }: { values: number[]; accent?: string; label: string }) {
  const w = 96;
  const h = 28;
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [2 + (i / (values.length - 1)) * (w - 6), 3 + (h - 6) * (1 - v / max)] as const);
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg width={w} height={h} role="img" aria-label={label} className="shrink-0 overflow-visible">
      <polyline
        points={pts.map((p) => p.join(",")).join(" ")}
        fill="none"
        stroke={CHART_COLORS.muted}
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={lx} cy={ly} r={3} fill={accent} stroke="#fff" strokeWidth={1.5} />
    </svg>
  );
}
