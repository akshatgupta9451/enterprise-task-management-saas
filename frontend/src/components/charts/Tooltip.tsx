import { useCallback, useRef, useState, type ReactNode, type RefObject } from "react";

export interface TooltipRow {
  label: string;
  value: string;
  color?: string;
}

interface TooltipState {
  x: number;
  y: number;
  title: string;
  rows: TooltipRow[];
}

/**
 * Positions one tooltip inside a `relative` chart container, from either the pointer
 * (hover) or an element's box (keyboard focus), so both get the same readout.
 */
export function useChartTooltip<T extends HTMLElement>(): {
  containerRef: RefObject<T | null>;
  tooltip: TooltipState | null;
  showAtPointer: (e: { clientX: number; clientY: number }, title: string, rows: TooltipRow[]) => void;
  showAtElement: (el: Element, title: string, rows: TooltipRow[]) => void;
  showAt: (x: number, y: number, title: string, rows: TooltipRow[]) => void;
  hide: () => void;
} {
  const containerRef = useRef<T | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const showAt = useCallback((x: number, y: number, title: string, rows: TooltipRow[]) => {
    setTooltip({ x, y, title, rows });
  }, []);

  const showAtPointer = useCallback(
    (e: { clientX: number; clientY: number }, title: string, rows: TooltipRow[]) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (box) setTooltip({ x: e.clientX - box.left, y: e.clientY - box.top, title, rows });
    },
    [],
  );

  const showAtElement = useCallback((el: Element, title: string, rows: TooltipRow[]) => {
    const box = containerRef.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (box) setTooltip({ x: r.left + r.width / 2 - box.left, y: r.top - box.top, title, rows });
  }, []);

  const hide = useCallback(() => setTooltip(null), []);
  return { containerRef, tooltip, showAtPointer, showAtElement, showAt, hide };
}

/** Values lead (strong), series names follow (secondary); series keyed by a short line. */
export function ChartTooltip({ tooltip, containerWidth }: { tooltip: TooltipState | null; containerWidth?: number }): ReactNode {
  if (!tooltip) return null;
  const width = 200;
  const half = width / 2;
  // Keep the tooltip inside the card horizontally.
  const left = containerWidth ? Math.min(Math.max(tooltip.x, half), Math.max(containerWidth - half, half)) : tooltip.x;
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 rounded-lg bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-slate-900/10"
      style={{ left, top: tooltip.y, width, transform: "translate(-50%, calc(-100% - 10px))" }}
    >
      <p className="mb-1 font-medium text-slate-500">{tooltip.title}</p>
      <ul className="space-y-0.5">
        {tooltip.rows.map((row) => (
          <li key={row.label} className="flex items-center gap-2">
            {row.color && <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: row.color }} />}
            <span className="font-semibold text-slate-900 tabular-nums">{row.value}</span>
            <span className="truncate text-slate-500">{row.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
