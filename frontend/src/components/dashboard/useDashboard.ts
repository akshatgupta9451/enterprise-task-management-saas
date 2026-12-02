import { useEffect, useMemo, useState } from "react";

import { tasksApi } from "@/api/endpoints";
import type { Project, Task, TaskPriority, TaskStatus, User } from "@/api/types";
import { addDays, daysFromToday, isOverdue, toISODate } from "@/lib/format";
import { PRIORITIES, STATUSES } from "@/lib/taskMeta";
import { useAppSelector } from "@/store/hooks";
import { TASK_PAGE_SIZE } from "@/store/tasksSlice";

/** Upper bound on projects summarized, to keep the dashboard to a handful of requests. */
export const MAX_PROJECTS = 25;

export type RangeDays = 7 | 14 | 30;

interface Loaded {
  tasks: Task[];
  /** Some project had more tasks than one page. */
  truncated: boolean;
  /** Projects whose tasks couldn't be loaded (e.g. private ones). */
  skipped: number;
}

/**
 * Loads every active project's tasks (the API lists tasks per project). Refetches when
 * any task changes anywhere in the app, keeping the previous data on screen meanwhile.
 */
export function useOrgTasks(orgId: string, projects: Project[], ready: boolean) {
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const revision = useAppSelector((s) => s.tasks.revision);
  const projectIds = projects
    .slice(0, MAX_PROJECTS)
    .map((p) => p.id)
    .join(",");

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setLoading(true);
    const ids = projectIds ? projectIds.split(",") : [];
    Promise.allSettled(ids.map((id) => tasksApi.list(orgId, id, { limit: TASK_PAGE_SIZE }))).then((results) => {
      if (cancelled) return;
      const pages = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      setData({
        tasks: pages.flatMap((p) => p.items),
        truncated: pages.some((p) => p.total > p.items.length),
        skipped: results.length - pages.length,
      });
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [orgId, projectIds, ready, revision]);

  // Different org: drop the old org's numbers rather than dimming them.
  useEffect(() => setData(null), [orgId]);

  return { data, loading };
}

export type ActivityKind = "created" | "completed" | "updated";

export interface ActivityEvent {
  id: string;
  kind: ActivityKind;
  at: string;
  task: Task;
  /** Known only for "created" (the reporter). */
  actorId: string | null;
}

/** Local calendar day of a timestamp. */
const dayOf = (iso: string) => toISODate(new Date(iso));

/**
 * Everything the dashboard shows, derived from one filtered slice of tasks so the
 * numbers in every widget agree.
 */
export function useDashboardMetrics(tasks: Task[] | undefined, me: User | null, rangeDays: RangeDays) {
  return useMemo(() => {
    if (!tasks || !me) return null;

    const today = new Date();
    const days = Array.from({ length: rangeDays }, (_, i) => toISODate(addDays(today, i - rangeDays + 1)));
    const start = days[0];
    const prevStart = toISODate(addDays(today, -2 * rangeDays + 1));
    const inRange = (iso: string | null) => iso !== null && dayOf(iso) >= start;
    const inPrev = (iso: string | null) => iso !== null && dayOf(iso) >= prevStart && dayOf(iso) < start;

    const open = tasks.filter((t) => t.status !== "done");
    const mineOpen = open.filter((t) => t.assignee_id === me.id);
    const overdue = open.filter(isOverdue);

    const countByDay = (field: "created_at" | "completed_at") => {
      const counts = new Map(days.map((d) => [d, 0]));
      for (const t of tasks) {
        const v = t[field];
        if (v && counts.has(dayOf(v))) counts.set(dayOf(v), counts.get(dayOf(v))! + 1);
      }
      return days.map((d) => counts.get(d)!);
    };
    const createdSeries = countByDay("created_at");
    const completedSeries = countByDay("completed_at");

    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, tasks.filter((t) => t.status === s).length])) as Record<
      TaskStatus,
      number
    >;
    const openByPriority = Object.fromEntries(
      PRIORITIES.map((p) => [p, open.filter((t) => t.priority === p).length]),
    ) as Record<TaskPriority, number>;

    // Activity is reconstructed from task timestamps; the API has no activity log yet.
    const activity: ActivityEvent[] = [];
    for (const t of tasks) {
      if (inRange(t.created_at)) activity.push({ id: `${t.id}:c`, kind: "created", at: t.created_at, task: t, actorId: t.reporter_id });
      if (t.completed_at && inRange(t.completed_at))
        activity.push({ id: `${t.id}:d`, kind: "completed", at: t.completed_at, task: t, actorId: null });
      const updatedLater = new Date(t.updated_at).getTime() - new Date(t.created_at).getTime() > 60_000;
      const notJustCompletion = !t.completed_at || Math.abs(new Date(t.updated_at).getTime() - new Date(t.completed_at).getTime()) > 5_000;
      if (updatedLater && notJustCompletion && inRange(t.updated_at))
        activity.push({ id: `${t.id}:u`, kind: "updated", at: t.updated_at, task: t, actorId: null });
    }
    activity.sort((a, b) => b.at.localeCompare(a.at));

    const myTasks = tasks.filter((t) => t.assignee_id === me.id);
    const byDue = (a: Task, b: Task) => {
      if (a.due_date === b.due_date) return PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority);
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return a.due_date < b.due_date ? -1 : 1;
    };

    return {
      days,
      openCount: open.length,
      mineOpenCount: mineOpen.length,
      overdueCount: overdue.length,
      dueThisWeek: open.filter((t) => t.due_date && daysFromToday(t.due_date) >= 0 && daysFromToday(t.due_date) <= 6).length,
      created: { value: tasks.filter((t) => inRange(t.created_at)).length, previous: tasks.filter((t) => inPrev(t.created_at)).length },
      completed: {
        value: tasks.filter((t) => inRange(t.completed_at)).length,
        previous: tasks.filter((t) => inPrev(t.completed_at)).length,
      },
      createdSeries,
      completedSeries,
      byStatus,
      total: tasks.length,
      openByPriority,
      activity: activity.slice(0, 20),
      overview: {
        upcoming: myTasks.filter((t) => t.status !== "done" && !isOverdue(t)).sort(byDue),
        overdue: myTasks.filter(isOverdue).sort(byDue),
        completed: myTasks
          .filter((t) => inRange(t.completed_at))
          .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "")),
        unassigned: open.filter((t) => !t.assignee_id).sort(byDue),
      },
    };
  }, [tasks, me, rangeDays]);
}

export type DashboardMetrics = NonNullable<ReturnType<typeof useDashboardMetrics>>;
