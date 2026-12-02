import { BarChart3, Table2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Card } from "@/components/ui/Display";
import { cn } from "@/lib/cn";

interface ChartCardProps {
  title: string;
  subtitle?: ReactNode;
  /** Rendered between the header and the chart (legends). */
  legend?: ReactNode;
  /** Header-right extras, e.g. a "View all" link. */
  actions?: ReactNode;
  /** Every chart has a table twin, so values never depend on hover or color. */
  table?: ReactNode;
  /** Dim the previous render while new data loads, instead of flashing a skeleton. */
  refreshing?: boolean;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}

export function ChartCard({
  title,
  subtitle,
  legend,
  actions,
  table,
  refreshing,
  className,
  bodyClassName,
  children,
}: ChartCardProps) {
  const [mode, setMode] = useState<"chart" | "table">("chart");
  return (
    <Card className={cn("flex flex-col", className)}>
      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {table && (
            <div className="inline-flex rounded-md bg-slate-100 p-0.5" role="group" aria-label={`${title} view`}>
              {(
                [
                  ["chart", BarChart3, "Chart"],
                  ["table", Table2, "Table"],
                ] as const
              ).map(([value, Icon, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  aria-label={`Show as ${label.toLowerCase()}`}
                  title={`Show as ${label.toLowerCase()}`}
                  onClick={() => setMode(value)}
                  className={cn(
                    "rounded p-1 transition-colors",
                    mode === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-700",
                  )}
                >
                  <Icon className="size-3.5" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {legend && mode === "chart" && <div className="px-5 pt-3">{legend}</div>}
      <div className={cn("flex-1 px-5 pt-4 pb-5 transition-opacity", refreshing && "opacity-50", bodyClassName)}>
        {mode === "table" && table ? table : children}
      </div>
    </Card>
  );
}

/** Compact table used as every chart's table view. */
export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            {head.map((h, i) => (
              <th key={h} className={cn("py-2 pr-3 font-medium", i > 0 && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 tabular-nums">
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) => (
                <td key={i} className={cn("py-2 pr-3", i === 0 ? "text-slate-800" : "text-right text-slate-600")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Legend: swatch shape mirrors the mark (rect for bars, short line for lines); text stays in text color. */
export function Legend({ items, shape = "rect" }: { items: { label: string; color: string }[]; shape?: "rect" | "line" }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5">
          {shape === "rect" ? (
            <span className="size-2.5 rounded-[3px]" style={{ background: item.color }} />
          ) : (
            <span className="h-0.5 w-3.5 rounded-full" style={{ background: item.color }} />
          )}
          {item.label}
        </li>
      ))}
    </ul>
  );
}
