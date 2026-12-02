import { ArrowRight, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import type { Project, Task, User } from "@/api/types";
import { AssigneeAvatar, DueDate, PriorityIcon, StatusBadge } from "@/components/tasks/TaskBits";
import { Card } from "@/components/ui/Display";
import { Skeleton } from "@/components/ui/Spinner";
import { cn } from "@/lib/cn";
import { STATUSES, STATUS_META, taskKey } from "@/lib/taskMeta";

import type { DashboardMetrics } from "./useDashboard";

type Tab = "upcoming" | "overdue" | "completed" | "unassigned";

const TABS: { key: Tab; label: string; empty: string }[] = [
  { key: "upcoming", label: "Upcoming", empty: "Nothing upcoming is assigned to you." },
  { key: "overdue", label: "Overdue", empty: "No overdue tasks. Nice work." },
  { key: "completed", label: "Completed", empty: "You haven't completed anything in this period." },
  { key: "unassigned", label: "Unassigned", empty: "Every open task has an owner." },
];

const ROW_LIMIT = 8;

/** Asana-style "My tasks" widget: tabs over the current user's work, plus the status mix. */
export function TaskOverview({
  metrics,
  projects,
  me,
  refreshing,
}: {
  metrics: DashboardMetrics | null;
  projects: Map<string, Project>;
  me: User | null;
  refreshing?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("upcoming");
  const navigate = useNavigate();
  const tasks: Task[] = metrics?.overview[tab] ?? [];
  const current = TABS.find((t) => t.key === tab)!;

  return (
    <Card className="flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
        <div>
          <h2 className="font-semibold text-slate-900">Task overview</h2>
          <p className="mt-0.5 text-xs text-slate-500">Your work across projects</p>
        </div>
        <Link
          to="/tasks?mine=1&view=list&sort=due_date"
          className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:text-indigo-500"
        >
          My tasks <ArrowRight className="size-4" />
        </Link>
      </div>

      {/* Status mix: single 100% bar; ordinal ramp, labeled legend carries the values. */}
      {metrics && metrics.total > 0 && (
        <div className="px-5 pt-4">
          <div className="flex h-2 gap-[2px]" role="img" aria-label={STATUSES.map((s) => `${metrics.byStatus[s]} ${STATUS_META[s].label}`).join(", ")}>
            {STATUSES.filter((s) => metrics.byStatus[s] > 0).map((s, i, arr) => (
              <div
                key={s}
                title={`${STATUS_META[s].label}: ${metrics.byStatus[s]}`}
                className={cn("h-full", i === arr.length - 1 && "rounded-r-[4px]")}
                style={{ flexGrow: metrics.byStatus[s], flexBasis: 0, background: STATUS_META[s].hex }}
              />
            ))}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            {STATUSES.map((s) => (
              <li key={s} className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px]" style={{ background: STATUS_META[s].hex }} />
                {STATUS_META[s].label}
                <span className="font-semibold text-slate-900 tabular-nums">{metrics.byStatus[s]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-5" role="tablist">
        {TABS.map((t) => {
          const count = metrics?.overview[t.key].length;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "-mb-px inline-flex items-center gap-1.5 border-b-2 px-2.5 pt-1 pb-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                tab === t.key ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800",
              )}
            >
              {t.label}
              {count !== undefined && (
                <span
                  className={cn(
                    "rounded-full px-1.5 text-xs tabular-nums",
                    t.key === "overdue" && count > 0 ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600",
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className={cn("flex-1 transition-opacity", refreshing && "opacity-50")}>
        {!metrics ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <CheckCircle2 className="size-6 text-slate-300" />
            <p className="text-sm text-slate-500">{current.empty}</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {tasks.slice(0, ROW_LIMIT).map((task) => {
              const project = projects.get(task.project_id);
              return (
                <li key={task.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/tasks?project=${task.project_id}&task=${task.id}`)}
                    className="flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-slate-50"
                  >
                    <span className="flex w-4 shrink-0 justify-center">
                      <PriorityIcon priority={task.priority} />
                    </span>
                    <span className="hidden w-16 shrink-0 text-xs font-medium text-slate-400 sm:inline">{taskKey(project, task)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800">{task.title}</span>
                      <span className="block truncate text-xs text-slate-500 sm:hidden">
                        {taskKey(project, task)} · {project?.name}
                      </span>
                    </span>
                    <span className="hidden w-36 shrink-0 truncate text-xs text-slate-500 lg:inline">{project?.name}</span>
                    <span className="hidden w-28 shrink-0 md:inline-flex">
                      <StatusBadge status={task.status} />
                    </span>
                    <span className="w-20 shrink-0 text-right">
                      <DueDate task={task} />
                    </span>
                    {tab === "unassigned" ? null : <AssigneeAvatar assigneeId={task.assignee_id} me={me} size="xs" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {tasks.length > ROW_LIMIT && (
          <p className="border-t border-slate-100 px-5 py-2.5 text-xs text-slate-500">
            {tasks.length - ROW_LIMIT} more not shown
          </p>
        )}
      </div>
    </Card>
  );
}
