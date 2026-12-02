import { useState, type KeyboardEvent } from "react";

import { CHART_COLORS } from "@/lib/taskMeta";

import { niceTicks, useWidth } from "./LineChart";
import { ChartTooltip, useChartTooltip } from "./Tooltip";

const MARGIN = { top: 18, right: 8, bottom: 28, left: 32 };

/** Column with a 4px rounded data end and a square baseline. */
function columnPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

/**
 * One series over time as columns (≤24px, with breathing room between them). The tallest
 * column carries a direct label; everything else is in the tooltip and the table view.
 * The whole column slot is the hover target, and arrow keys step through days.
 */
export function BarTimeChart({
  xLabels,
  values,
  unit,
  ariaLabel,
  color = CHART_COLORS.series1,
  height = 220,
}: {
  xLabels: string[];
  values: number[];
  unit: string;
  ariaLabel: string;
  color?: string;
  height?: number;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const { containerRef, tooltip, showAt, hide } = useChartTooltip<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const n = values.length;
  const plotW = Math.max(width - MARGIN.left - MARGIN.right, 10);
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const ticks = niceTicks(Math.max(1, ...values));
  const yMax = ticks[ticks.length - 1];
  const band = plotW / Math.max(n, 1);
  const barW = Math.max(2, Math.min(24, band - Math.max(2, band * 0.3)));
  const x = (i: number) => MARGIN.left + i * band + (band - barW) / 2;
  const y = (v: number) => MARGIN.top + plotH - (v / yMax) * plotH;
  const peak = values.reduce((best, v, i) => (v > values[best] ? i : best), 0);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 64))));

  function activate(i: number | null) {
    setActive(i);
    if (i === null) return hide();
    showAt(x(i) + barW / 2, y(values[i]), xLabels[i], [{ label: unit, value: String(values[i]), color }]);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowRight") activate(Math.min(n - 1, (active ?? -1) + 1));
    else if (e.key === "ArrowLeft") activate(Math.max(0, (active ?? n) - 1));
    else if (e.key === "Escape") activate(null);
    else return;
    e.preventDefault();
  }

  return (
    <div
      ref={(el) => {
        ref.current = el;
        containerRef.current = el;
      }}
      className="relative"
    >
      {width > 0 && n > 0 ? (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={() => activate(null)}
          onPointerLeave={() => activate(null)}
          className="block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={MARGIN.left} x2={MARGIN.left + plotW} y1={y(t)} y2={y(t)} stroke={CHART_COLORS.grid} strokeWidth={1} />
              <text x={MARGIN.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-slate-400 text-[11px] tabular-nums">
                {t}
              </text>
            </g>
          ))}
          {values.map((v, i) => {
            const top = y(v);
            const h = MARGIN.top + plotH - top;
            return (
              <g key={i}>
                {/* Hit target: the full column slot, wider and taller than the bar. */}
                <rect
                  x={MARGIN.left + i * band}
                  y={MARGIN.top}
                  width={band}
                  height={plotH}
                  fill={active === i ? "#f1f5f9" : "transparent"}
                  onPointerMove={() => active !== i && activate(i)}
                />
                {v > 0 && (
                  <path
                    d={columnPath(x(i), top, barW, h)}
                    fill={color}
                    opacity={active === null || active === i ? 1 : 0.55}
                    pointerEvents="none"
                    className="transition-opacity duration-150"
                  />
                )}
              </g>
            );
          })}
          {values[peak] > 0 && active === null && (
            <text x={x(peak) + barW / 2} y={y(values[peak]) - 6} textAnchor="middle" className="fill-slate-700 text-[11px] font-semibold tabular-nums">
              {values[peak]}
            </text>
          )}
          {xLabels.map((label, i) => {
            const show = i === n - 1 || (i % labelEvery === 0 && n - 1 - i >= labelEvery);
            if (!show) return null;
            return (
              <text
                key={i}
                x={x(i) + barW / 2}
                y={height - 8}
                textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
                className="fill-slate-400 text-[11px]"
              >
                {label}
              </text>
            );
          })}
        </svg>
      ) : (
        <div style={{ height }} />
      )}
      <ChartTooltip tooltip={tooltip} containerWidth={width} />
    </div>
  );
}
