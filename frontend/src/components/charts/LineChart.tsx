import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { CHART_COLORS } from "@/lib/taskMeta";

import { ChartTooltip, useChartTooltip } from "./Tooltip";

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

interface LineChartProps {
  /** One label per x position (e.g. "2 Dec"). */
  xLabels: string[];
  series: LineSeries[];
  height?: number;
  ariaLabel: string;
  /** Single-series only: a 10% wash of the series color under the line. */
  area?: boolean;
}

const MARGIN = { top: 12, right: 40, bottom: 28, left: 32 };

/** Round the axis max up to a clean number and return evenly spaced ticks. */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / count;
  const mag = 10 ** Math.floor(Math.log10(rough));
  // Counts are whole numbers, so never step below 1.
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= rough) ?? 10 * mag);
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/**
 * Multi-series line chart on ONE y-axis: 2px lines, hairline solid grid, end dots with a
 * 2px surface ring, direct end labels when they don't collide, and a crosshair that
 * snaps to the nearest x and lists every series. Arrow keys move the crosshair.
 */
export function LineChart({ xLabels, series, height = 220, ariaLabel, area = false }: LineChartProps) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const { containerRef, tooltip, showAt, hide } = useChartTooltip<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const n = xLabels.length;
  const plotW = Math.max(width - MARGIN.left - MARGIN.right, 10);
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const ticks = niceTicks(Math.max(1, ...series.flatMap((s) => s.values)));
  const yMax = ticks[ticks.length - 1];
  const x = (i: number) => MARGIN.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => MARGIN.top + plotH - (v / yMax) * plotH;
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 64))));

  function activate(i: number | null) {
    setActive(i);
    if (i === null) return hide();
    const top = Math.min(...series.map((s) => y(s.values[i])));
    showAt(
      x(i),
      top,
      xLabels[i],
      series.map((s) => ({ label: s.label, value: String(s.values[i]), color: s.color })),
    );
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowRight") activate(Math.min(n - 1, (active ?? -1) + 1));
    else if (e.key === "ArrowLeft") activate(Math.max(0, (active ?? n) - 1));
    else if (e.key === "Escape") activate(null);
    else return;
    e.preventDefault();
  }

  // End labels: only when the two ends are far enough apart not to collide.
  const ends = series.map((s) => ({ s, yEnd: y(s.values[n - 1] ?? 0) }));
  const endsCollide = ends.some((a, i) => ends.some((b, j) => i < j && Math.abs(a.yEnd - b.yEnd) < 14));

  return (
    <div
      ref={(el) => {
        ref.current = el;
        containerRef.current = el;
      }}
      className="relative"
    >
      {width > 0 && n > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={() => activate(null)}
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
          {xLabels.map((label, i) => {
            // Evenly spaced labels plus the last one, skipping any that would crowd it.
            const show = i === n - 1 || (i % labelEvery === 0 && n - 1 - i >= labelEvery);
            if (!show) return null;
            return (
              <text
                key={i}
                x={x(i)}
                y={height - 8}
                textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
                className="fill-slate-400 text-[11px]"
              >
                {label}
              </text>
            );
          })}
          {active !== null && (
            <line x1={x(active)} x2={x(active)} y1={MARGIN.top} y2={MARGIN.top + plotH} stroke="#94a3b8" strokeWidth={1} />
          )}
          {area && series.length === 1 && n > 1 && (
            <polygon
              points={`${x(0)},${y(0)} ${series[0].values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} ${x(n - 1)},${y(0)}`}
              fill={series[0].color}
              fillOpacity={0.1}
            />
          )}
          {series.map((s) => (
            <polyline
              key={s.key}
              points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {series.map((s) => {
            const i = active ?? n - 1;
            return <circle key={s.key} cx={x(i)} cy={y(s.values[i])} r={4} fill={s.color} stroke="#fff" strokeWidth={2} />;
          })}
          {active === null &&
            !endsCollide &&
            ends.map(({ s, yEnd }) => (
              <text key={s.key} x={x(n - 1) + 8} y={yEnd} dy="0.32em" className="fill-slate-700 text-[11px] font-semibold tabular-nums">
                {s.values[n - 1]}
              </text>
            ))}
          {/* Hit layer: the whole plot finds the nearest x. */}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={plotW}
            height={plotH}
            fill="transparent"
            onPointerMove={(e) => {
              const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
              const rel = (e.clientX - box.left - MARGIN.left) / plotW;
              activate(Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1)))));
            }}
            onPointerLeave={() => activate(null)}
          />
        </svg>
      )}
      {width === 0 && <div style={{ height }} />}
      <ChartTooltip tooltip={tooltip} containerWidth={width} />
    </div>
  );
}
