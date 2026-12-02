import { AlertTriangle, CheckCircle2, CircleDot, FolderKanban, Plus, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";

import { ChartCard, DataTable, Legend } from "@/components/charts/ChartCard";
import { ColumnChart } from "@/components/charts/ColumnChart";
import { LineChart } from "@/components/charts/LineChart";
import { StackedBars, type StackRow } from "@/components/charts/StackedBars";
import { ActivityFeed } from "@/components/dashboard/ActivityFeed";
import { StatTile } from "@/components/dashboard/StatTile";
import { TaskOverview } from "@/components/dashboard/TaskOverview";
import { MAX_PROJECTS, useDashboardMetrics, useOrgTasks, type RangeDays } from "@/components/dashboard/useDashboard";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState } from "@/components/ui/Display";
import { FilterSelect } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import { greeting, parseISODate } from "@/lib/format";
import { CHART_COLORS, PRIORITIES, PRIORITY_META, STATUSES, STATUS_META } from "@/lib/taskMeta";
import { selectActiveProjects, useAppSelector, useOrgId } from "@/store/hooks";

import { ProjectMark } from "./ProjectsPage";

const RANGES: { days: RangeDays; label: string }[] = [
  { days: 7, label: "7 days" },
  { days: 14, label: "14 days" },
  { days: 30, label: "30 days" },
];

const PROGRESS_ROWS = 8;

const shortDate = (iso: string) => parseISODate(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function DashboardPage() {
  const orgId = useOrgId();
  const navigate = useNavigate();
  const me = useAppSelector((s) => s.auth.user);
  const projects = useAppSelector(selectActiveProjects);
  const projectsStatus = useAppSelector((s) => s.projects.status);

  // One filter row scopes every widget below it.
  const [rangeDays, setRangeDays] = useState<RangeDays>(14);
  const [projectFilter, setProjectFilter] = useState("");

  const { data, loading } = useOrgTasks(orgId, projects, projectsStatus === "succeeded");
  const tasks = useMemo(
    () => (data ? data.tasks.filter((t) => !projectFilter || t.project_id === projectFilter) : undefined),
    [data, projectFilter],
  );
  const metrics = useDashboardMetrics(tasks, me, rangeDays);
  const refreshing = loading && data !== null;
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const rangeLabel = `last ${rangeDays} days`;

  const progressRows: StackRow[] = useMemo(() => {
    if (!tasks) return [];
    const scoped = projectFilter ? projects.filter((p) => p.id === projectFilter) : projects;
    return scoped
      .map((p) => {
        const own = tasks.filter((t) => t.project_id === p.id);
        const done = own.filter((t) => t.status === "done").length;
        return {
          id: p.id,
          name: p.name,
          total: own.length,
          label: (
            <Link to={`/tasks?project=${p.id}`} className="group flex min-w-0 items-center gap-2">
              <ProjectMark project={p} size="sm" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-slate-800 group-hover:text-indigo-600">{p.name}</span>
                <span className="block text-xs text-slate-500">{own.length} tasks</span>
              </span>
            </Link>
          ),
          segments: STATUSES.map((s) => ({
            key: s,
            label: STATUS_META[s].label,
            value: own.filter((t) => t.status === s).length,
            color: STATUS_META[s].hex,
          })),
          endLabel: own.length ? `${Math.round((done / own.length) * 100)}%` : "–",
        };
      })
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total);
  }, [tasks, projects, projectFilter]);

  if (projectsStatus === "succeeded" && projects.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<FolderKanban className="size-6" />}
          title="Welcome to TaskFlow"
          description="Create your first project, then add tasks, set deadlines and track progress here."
          action={
            <Button icon={<Plus className="size-4" />} onClick={() => navigate("/projects")}>
              Create a project
            </Button>
          }
        />
      </Card>
    );
  }

  const xLabels = metrics?.days.map(shortDate) ?? [];
  const trendSeries = metrics
    ? [
        { key: "created", label: "Created", color: CHART_COLORS.series1, values: metrics.createdSeries },
        { key: "completed", label: "Completed", color: CHART_COLORS.series2, values: metrics.completedSeries },
      ]
    : [];

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500">{greeting()}, {me?.full_name.split(" ")[0]}</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900">Dashboard</h1>
        </div>
        {/* Filters: one row, date range first. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-white p-0.5 shadow-sm ring-1 ring-slate-200" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <button
                key={r.days}
                type="button"
                aria-pressed={rangeDays === r.days}
                onClick={() => setRangeDays(r.days)}
                className={cn(
                  "h-8 rounded-md px-3 text-sm font-medium transition-colors",
                  rangeDays === r.days ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
          <FilterSelect value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Project" className="w-auto min-w-44">
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </FilterSelect>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatTile
          label="Open tasks"
          value={metrics?.openCount}
          icon={<CircleDot className="size-4" />}
          hint={metrics && `${metrics.mineOpenCount} assigned to you`}
          refreshing={refreshing}
        />
        <StatTile
          label="Overdue"
          value={metrics?.overdueCount}
          icon={<AlertTriangle className="size-4" style={{ color: CHART_COLORS.critical }} />}
          hint={
            metrics &&
            (metrics.overdueCount > 0 ? (
              <span className="inline-flex items-center gap-1 font-medium" style={{ color: CHART_COLORS.critical }}>
                <AlertTriangle className="size-3" aria-hidden="true" /> Needs attention · {metrics.dueThisWeek} due this week
              </span>
            ) : (
              `${metrics.dueThisWeek} due this week`
            ))
          }
          refreshing={refreshing}
        />
        <StatTile
          label="Created"
          value={metrics?.created.value}
          icon={<Sparkles className="size-4" />}
          delta={metrics ? { current: metrics.created.value, previous: metrics.created.previous, period: `${rangeDays}d`, upIsGood: null } : undefined}
          trend={metrics?.createdSeries}
          refreshing={refreshing}
        />
        <StatTile
          label="Completed"
          value={metrics?.completed.value}
          icon={<CheckCircle2 className="size-4" />}
          delta={
            metrics
              ? { current: metrics.completed.value, previous: metrics.completed.previous, period: `${rangeDays}d`, upIsGood: true }
              : undefined
          }
          trend={metrics?.completedSeries}
          refreshing={refreshing}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          <TaskOverview metrics={metrics} projects={projectById} me={me} refreshing={refreshing} />

          <ChartCard
            title="Project progress"
            subtitle="Share of tasks in each status · % done at the end"
            refreshing={refreshing}
            legend={<Legend items={STATUSES.map((s) => ({ label: STATUS_META[s].label, color: STATUS_META[s].hex }))} />}
            table={
              <DataTable
                head={["Project", ...STATUSES.map((s) => STATUS_META[s].label), "Done %"]}
                rows={progressRows.map((r) => [r.name, ...r.segments.map((s) => s.value), r.endLabel])}
              />
            }
          >
            {!metrics ? (
              <div className="h-40 animate-pulse rounded-lg bg-slate-100" />
            ) : progressRows.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No tasks yet.</p>
            ) : (
              <>
                <StackedBars rows={progressRows.slice(0, PROGRESS_ROWS)} />
                {progressRows.length > PROGRESS_ROWS && (
                  <p className="mt-4 text-xs text-slate-500">
                    Showing the {PROGRESS_ROWS} largest of {progressRows.length} projects. The table view lists all of them.
                  </p>
                )}
              </>
            )}
          </ChartCard>

          <ChartCard
            title="Throughput"
            subtitle={`Tasks created and completed per day, ${rangeLabel}`}
            refreshing={refreshing}
            legend={<Legend shape="line" items={trendSeries.map((s) => ({ label: s.label, color: s.color }))} />}
            table={
              <DataTable
                head={["Day", "Created", "Completed"]}
                rows={(metrics?.days ?? []).map((d, i) => [shortDate(d), metrics!.createdSeries[i], metrics!.completedSeries[i]])}
              />
            }
          >
            {metrics ? (
              <LineChart xLabels={xLabels} series={trendSeries} ariaLabel={`Tasks created and completed per day, ${rangeLabel}`} />
            ) : (
              <div className="h-[220px] animate-pulse rounded-lg bg-slate-100" />
            )}
          </ChartCard>
        </div>

        <div className="min-w-0 space-y-6">
          <ActivityFeed events={metrics?.activity} projects={projectById} me={me} refreshing={refreshing} rangeLabel={rangeLabel} />

          <ChartCard
            title="Open work by priority"
            subtitle={metrics ? `${metrics.openCount} open tasks` : undefined}
            refreshing={refreshing}
            table={
              <DataTable
                head={["Priority", "Open tasks"]}
                rows={PRIORITIES.map((p) => [PRIORITY_META[p].label, metrics?.openByPriority[p] ?? 0])}
              />
            }
          >
            {metrics ? (
              <ColumnChart
                unit="open tasks"
                columns={PRIORITIES.map((p) => ({ key: p, label: PRIORITY_META[p].label, value: metrics.openByPriority[p] }))}
              />
            ) : (
              <div className="h-40 animate-pulse rounded-lg bg-slate-100" />
            )}
          </ChartCard>
        </div>
      </div>

      {data && (data.truncated || data.skipped > 0 || projects.length > MAX_PROJECTS) && (
        <p className="mt-6 text-xs text-slate-500">
          {projects.length > MAX_PROJECTS && `Summarizing the first ${MAX_PROJECTS} of ${projects.length} projects. `}
          {data.truncated && "Large projects are summarized from their first 200 tasks. "}
          {data.skipped > 0 && `${data.skipped} project(s) you can't open are excluded.`}
        </p>
      )}
    </>
  );
}
