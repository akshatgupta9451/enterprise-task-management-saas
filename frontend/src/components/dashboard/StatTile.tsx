import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { ReactNode } from "react";

import { Sparkline } from "@/components/charts/ColumnChart";
import { Card } from "@/components/ui/Display";
import { Skeleton } from "@/components/ui/Spinner";
import { cn } from "@/lib/cn";

interface StatTileProps {
  label: string;
  value: number | undefined;
  icon: ReactNode;
  /** Secondary line under the value. */
  hint?: ReactNode;
  /** Change vs the previous period of the same length; `upIsGood: null` when neither direction is good or bad. */
  delta?: { current: number; previous: number; period: string; upIsGood: boolean | null };
  trend?: number[];
  refreshing?: boolean;
  /** Display format for the value, e.g. a percentage or a duration. */
  format?: (value: number) => string;
}

function Delta({ current, previous, period, upIsGood }: NonNullable<StatTileProps["delta"]>) {
  const diff = current - previous;
  const good = diff === 0 || upIsGood === null ? null : diff > 0 === upIsGood;
  const Icon = diff > 0 ? ArrowUpRight : diff < 0 ? ArrowDownRight : Minus;
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-medium tabular-nums",
          good === null ? "bg-slate-100 text-slate-600" : good ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700",
        )}
      >
        <Icon className="size-3" aria-hidden="true" />
        {diff > 0 ? "+" : ""}
        {diff}
      </span>
      <span className="text-slate-500">vs previous {period}</span>
    </span>
  );
}

/** Label · value · delta · sparkline. The value uses proportional figures at display size. */
export function StatTile({ label, value, icon, hint, delta, trend, refreshing, format }: StatTileProps) {
  return (
    <Card className={cn("flex flex-col gap-3 p-4 transition-opacity sm:p-5", refreshing && "opacity-60")}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-600">{label}</p>
        <span className="text-slate-400">{icon}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        {value === undefined ? (
          <Skeleton className="h-9 w-16" />
        ) : (
          <p className="text-3xl leading-none font-semibold tracking-tight text-slate-900">{format ? format(value) : value.toLocaleString()}</p>
        )}
        {trend && value !== undefined && <Sparkline values={trend} label={`${label} per day`} />}
      </div>
      <div className="min-h-5">{value !== undefined && (delta ? <Delta {...delta} /> : <p className="text-xs text-slate-500">{hint}</p>)}</div>
    </Card>
  );
}
