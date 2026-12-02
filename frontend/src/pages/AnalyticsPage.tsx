import { AlertTriangle, CheckCircle2, CircleDot, Gauge, Timer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { analyticsApi } from "@/api/endpoints";
import { errorMessage } from "@/api/errors";
import type { AnalyticsReport } from "@/api/types";
import { BarTimeChart } from "@/components/charts/BarTimeChart";
import { ChartCard, DataTable } from "@/components/charts/ChartCard";
import { ColumnChart } from "@/components/charts/ColumnChart";
import { LineChart } from "@/components/charts/LineChart";
import { MeterList } from "@/components/charts/MeterList";
import { StatTile } from "@/components/dashboard/StatTile";
import { Avatar, Card, ErrorBanner } from "@/components/ui/Display";
import { FilterSelect } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import { parseISODate } from "@/lib/format";
import { CHART_COLORS, STATUS_META } from "@/lib/taskMeta";
import { selectActiveProjects, useAppSelector, useOrgId } from "@/store/hooks";

import { ProjectMark } from "./ProjectsPage";

type Days = 7 | 30 | 90;
const RANGES: { days: Days; label: string }[] = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

/** Ordinal ramp (validated, light -> dark): older pending work is darker. */
const AGE_RAMP = ["#86b6ef", "#5598e7", "#256abf", "#104281"];
const AGE_LABEL: Record<string, string> = { "0-7": "≤ 7 days", "8-30": "8–30 days", "31-90": "31–90 days", "90+": "> 90 days" };

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const shortDate = (iso: string) => parseISODate(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const daysLabel = (v: number | null) => (v === null ? "–" : v < 1 ? `${Math.round(v * 24)} h` : `${v.toFixed(1)} d`);

/** Loads the report; keeps the previous one on screen (dimmed) while a new one loads. */
function useAnalytics(orgId: string, days: Days, projectId: string) {
  const [report, setReport] = useState<AnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const revision = useAppSelector((s) => s.tasks.revision); // refresh after any task change

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    analyticsApi
      .get(orgId, { days, tz: TIME_ZONE, project_id: projectId || undefined })
      .then((r) => !cancelled && (setReport(r), setError(null)))
      .catch((e) => !cancelled && setError(errorMessage(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [orgId, days, projectId, revision, attempt]);

  useEffect(() => setReport(null), [orgId]);
  return { report, loading, error, retry: () => setAttempt((a) => a + 1) };
}

function TeamTable({ team, days }: { team: AnalyticsReport["team"]; days: Days }) {
  const max = Math.max(1, ...team.map((m) => m.completed_in_range));
  if (team.length === 0) return <p className="py-8 text-center text-sm text-slate-500">No tasks in this period.</p>;
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full text-sm sm:min-w-[640px]">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            <th className="py-2 pr-3 pl-5 font-medium">Member</th>
            <th className="w-[34%] py-2 pr-3 font-medium">Completed ({days}d)</th>
            <th className="py-2 pr-3 text-right font-medium">Pending</th>
            <th className="py-2 pr-5 text-right font-medium sm:pr-3">Overdue</th>
            <th className="hidden py-2 pr-3 text-right font-medium sm:table-cell" title="Average time from created to done">
              Avg cycle
            </th>
            <th className="hidden py-2 pr-5 text-right font-medium sm:table-cell" title="Completed on or before the due date">
              On time
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {team.map((m) => (
            <tr key={m.user_id ?? "unassigned"} className="hover:bg-slate-50/70">
              <td className="py-2.5 pr-3 pl-5">
                <span className="flex items-center gap-2.5">
                  {m.user_id ? (
                    <Avatar name={m.name} seed={m.user_id} size="sm" />
                  ) : (
                    <span className="size-7 shrink-0 rounded-full border border-dashed border-slate-300" />
                  )}
                  <span className={cn("truncate font-medium", m.user_id ? "text-slate-800" : "text-slate-500")}>{m.name}</span>
                </span>
              </td>
              <td className="py-2.5 pr-3">
                {/* In-cell bar on a shared scale; the number carries the value. */}
                <span className="flex items-center gap-2">
                  <span className="h-2 flex-1">
                    <span
                      className="block h-full rounded-r-[4px] transition-[width] duration-500"
                      style={{ width: `${(m.completed_in_range / max) * 100}%`, minWidth: m.completed_in_range ? 3 : 0, background: CHART_COLORS.series1 }}
                    />
                  </span>
                  <span className="w-7 text-right font-semibold text-slate-900 tabular-nums">{m.completed_in_range}</span>
                </span>
              </td>
              <td className="py-2.5 pr-3 text-right text-slate-700 tabular-nums">{m.pending}</td>
              <td className="py-2.5 pr-5 text-right tabular-nums sm:pr-3">
                {m.overdue > 0 ? (
                  <span className="inline-flex items-center gap-1 font-medium" style={{ color: CHART_COLORS.critical }}>
                    <AlertTriangle className="size-3.5" aria-hidden="true" />
                    {m.overdue}
                  </span>
                ) : (
                  <span className="text-slate-400">0</span>
                )}
              </td>
              {/* Secondary columns hide on phones; the table view keeps them. */}
              <td className="hidden py-2.5 pr-3 text-right text-slate-700 tabular-nums sm:table-cell">{daysLabel(m.avg_cycle_days)}</td>
              <td className="hidden py-2.5 pr-5 text-right text-slate-700 tabular-nums sm:table-cell">{pct(m.on_time_rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AnalyticsPage() {
  const orgId = useOrgId();
  const projects = useAppSelector(selectActiveProjects);
  const [days, setDays] = useState<Days>(30);
  const [projectId, setProjectId] = useState("");
  const { report, loading, error, retry } = useAnalytics(orgId, days, projectId);
  const refreshing = loading && report !== null;
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const s = report?.summary;
  const xLabels = report?.daily.map((d) => shortDate(d.date)) ?? [];
  const range = `last ${days} days`;

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Analytics</h1>
          <p className="mt-1 text-sm text-slate-500">
            Delivery across the projects you can see · days in {TIME_ZONE.replace(/_/g, " ")}
          </p>
        </div>
        {/* One filter row, date range first; it scopes everything below. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-white p-0.5 shadow-sm ring-1 ring-slate-200" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <button
                key={r.days}
                type="button"
                aria-pressed={days === r.days}
                onClick={() => setDays(r.days)}
                className={cn(
                  "h-8 rounded-md px-3 text-sm font-medium transition-colors",
                  days === r.days ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
          <FilterSelect value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project" className="w-auto min-w-44">
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </FilterSelect>
        </div>
      </div>

      {error && (
        <div className="mb-6">
          <ErrorBanner message={error} onRetry={retry} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatTile
          label="Completed"
          value={s?.completed_in_range}
          icon={<CheckCircle2 className="size-4" />}
          delta={s ? { current: s.completed_in_range, previous: s.completed_previous, period: `${days}d`, upIsGood: true } : undefined}
          trend={report?.daily.map((d) => d.completed)}
          refreshing={refreshing}
        />
        <StatTile
          label="Pending"
          value={s?.pending}
          icon={<CircleDot className="size-4" />}
          hint={
            s &&
            (s.overdue > 0 ? (
              <span className="inline-flex items-center gap-1 font-medium" style={{ color: CHART_COLORS.critical }}>
                <AlertTriangle className="size-3" aria-hidden="true" /> {s.overdue} overdue
              </span>
            ) : (
              "None overdue"
            ))
          }
          trend={report?.daily.map((d) => d.pending)}
          refreshing={refreshing}
        />
        <StatTile
          label="Completion rate"
          value={s?.completion_rate}
          format={(v) => `${Math.round(v * 100)}%`}
          icon={<Gauge className="size-4" />}
          hint={s && `${s.completed} of ${s.total} tasks done`}
          refreshing={refreshing}
        />
        <StatTile
          label="Avg cycle time"
          // -1 stands for "nothing completed yet", so the tile shows "–" instead of loading forever.
          value={s ? (s.avg_cycle_days ?? -1) : undefined}
          format={(v) => (v < 0 ? "–" : daysLabel(v))}
          icon={<Timer className="size-4" />}
          hint={s && `Created → done · ${pct(s.on_time_rate)} on time`}
          refreshing={refreshing}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          <ChartCard
            title="Completed tasks"
            subtitle={`Per day, ${range}${s ? ` · ${s.completed_in_range} total` : ""}`}
            refreshing={refreshing}
            table={<DataTable head={["Day", "Completed", "Created"]} rows={(report?.daily ?? []).map((d) => [shortDate(d.date), d.completed, d.created])} />}
          >
            {report ? (
              <BarTimeChart xLabels={xLabels} values={report.daily.map((d) => d.completed)} unit="completed" ariaLabel={`Tasks completed per day, ${range}`} />
            ) : (
              <div className="h-[220px] animate-pulse rounded-lg bg-slate-100" />
            )}
          </ChartCard>

          <ChartCard
            title="Pending tasks"
            subtitle={`Open at the end of each day, ${range}`}
            refreshing={refreshing}
            table={<DataTable head={["Day", "Pending"]} rows={(report?.daily ?? []).map((d) => [shortDate(d.date), d.pending])} />}
          >
            {report ? (
              <LineChart
                area
                xLabels={xLabels}
                series={[{ key: "pending", label: "Pending", color: CHART_COLORS.series1, values: report.daily.map((d) => d.pending) }]}
                ariaLabel={`Pending tasks at the end of each day, ${range}`}
              />
            ) : (
              <div className="h-[220px] animate-pulse rounded-lg bg-slate-100" />
            )}
          </ChartCard>
        </div>

        <div className="min-w-0 space-y-6">
          <ChartCard
            title="Pending by status"
            subtitle={s ? `${s.pending} open tasks` : undefined}
            refreshing={refreshing}
            table={<DataTable head={["Status", "Tasks"]} rows={(report?.pending_by_status ?? []).map((b) => [STATUS_META[b.key].label, b.count])} />}
          >
            {report && s ? (
              <MeterList
                track={false}
                labelWidth="narrow"
                rows={report.pending_by_status.map((b) => ({
                  id: b.key,
                  name: STATUS_META[b.key].label,
                  label: (
                    <span className="flex items-center gap-2 text-sm text-slate-700">
                      <span className="size-2.5 rounded-[3px]" style={{ background: STATUS_META[b.key].hex }} />
                      {STATUS_META[b.key].label}
                    </span>
                  ),
                  value: b.count / Math.max(1, ...report.pending_by_status.map((x) => x.count)),
                  endLabel: String(b.count),
                  color: STATUS_META[b.key].hex,
                  tooltip: [{ label: "tasks", value: String(b.count), color: STATUS_META[b.key].hex }],
                }))}
              />
            ) : (
              <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
            )}
          </ChartCard>

          <ChartCard
            title="Pending by age"
            subtitle="How long open tasks have been waiting"
            refreshing={refreshing}
            table={<DataTable head={["Age", "Tasks"]} rows={(report?.pending_by_age ?? []).map((b) => [AGE_LABEL[b.key], b.count])} />}
          >
            {report ? (
              <ColumnChart
                unit="open tasks"
                height={150}
                columns={report.pending_by_age.map((b, i) => ({ key: b.key, label: AGE_LABEL[b.key], value: b.count, color: AGE_RAMP[i] }))}
              />
            ) : (
              <div className="h-40 animate-pulse rounded-lg bg-slate-100" />
            )}
          </ChartCard>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-5">
        <ChartCard
          className="min-w-0 xl:col-span-3"
          title="Team productivity"
          subtitle={`By assignee · completed in the ${range}, workload now`}
          refreshing={refreshing}
          table={
            <DataTable
              head={["Member", "Completed", "Pending", "Overdue", "Avg cycle", "On time"]}
              rows={(report?.team ?? []).map((m) => [m.name, m.completed_in_range, m.pending, m.overdue, daysLabel(m.avg_cycle_days), pct(m.on_time_rate)])}
            />
          }
        >
          {report ? <TeamTable team={report.team} days={days} /> : <div className="h-48 animate-pulse rounded-lg bg-slate-100" />}
        </ChartCard>

        <ChartCard
          className="min-w-0 xl:col-span-2"
          title="Project completion"
          subtitle="Share of each project's tasks that are done"
          refreshing={refreshing}
          table={
            <DataTable
              head={["Project", "Done", "Total", "Complete"]}
              rows={(report?.projects ?? []).map((p) => [p.name, p.completed, p.total, pct(p.completion_rate)])}
            />
          }
        >
          {report ? (
            report.projects.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No tasks yet.</p>
            ) : (
              <MeterList
                rows={report.projects.map((p) => {
                  const project = projectById.get(p.project_id);
                  return {
                    id: p.project_id,
                    name: p.name,
                    label: (
                      <Link to={`/tasks?project=${p.project_id}`} className="group flex min-w-0 items-center gap-2">
                        {project && <ProjectMark project={project} size="sm" />}
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-800 group-hover:text-indigo-600">{p.name}</span>
                          <span className="block text-xs text-slate-500">
                            {p.completed}/{p.total} done
                          </span>
                        </span>
                      </Link>
                    ),
                    value: p.completion_rate,
                    endLabel: pct(p.completion_rate),
                    tooltip: [
                      { label: "complete", value: pct(p.completion_rate), color: CHART_COLORS.series1 },
                      { label: "pending", value: String(p.pending) },
                      { label: "overdue", value: String(p.overdue) },
                    ],
                  };
                })}
              />
            )
          ) : (
            <div className="h-48 animate-pulse rounded-lg bg-slate-100" />
          )}
        </ChartCard>
      </div>

      {report && (
        <Card className="mt-6 px-5 py-3 text-xs text-slate-500">
          Covers {report.projects.length} active project{report.projects.length === 1 ? "" : "s"} you can see, {shortDate(report.start)} – {shortDate(report.end)}.
          Archived projects and deleted tasks are excluded. A task counts as completed on the day it last moved to Done.
        </Card>
      )}
    </>
  );
}
