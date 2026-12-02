import { Archive, Check, ChevronDown, FolderKanban, KanbanSquare, List, ListTodo, Plus, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import type { Task, TaskPriority, TaskQuery, TaskSort, TaskStatus } from "@/api/types";
import { TaskBoard, type BoardMove } from "@/components/tasks/TaskBoard";
import { TaskDrawer } from "@/components/tasks/TaskDrawer";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskList } from "@/components/tasks/TaskList";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ErrorBanner } from "@/components/ui/Display";
import { Checkbox, FilterSelect } from "@/components/ui/Field";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { Skeleton } from "@/components/ui/Spinner";
import { cn } from "@/lib/cn";
import { pluralize } from "@/lib/format";
import { PRIORITIES, PRIORITY_META, SORT_OPTIONS, STATUSES, STATUS_META, taskKey } from "@/lib/taskMeta";
import { useDebouncedValue } from "@/lib/useDebounce";
import { selectActiveProjects, useAppDispatch, useAppSelector, useOrgId, useToast } from "@/store/hooks";
import { projectSelectors } from "@/store/projectsSlice";
import { createTask, fetchTasks, moveTask, refreshTask, TASK_PAGE_SIZE, taskSelectors } from "@/store/tasksSlice";

import { ProjectMark } from "./ProjectsPage";

type View = "board" | "list";

/** Filters live in the URL so views are linkable and survive reloads. */
function useTaskParams() {
  const [params, setParams] = useSearchParams();
  const update = useCallback(
    (changes: Record<string, string | null>) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === "") next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  return { params, update };
}

export function TasksPage() {
  const dispatch = useAppDispatch();
  const orgId = useOrgId();
  const toast = useToast();
  const navigate = useNavigate();
  const me = useAppSelector((s) => s.auth.user);
  const activeProjects = useAppSelector(selectActiveProjects);
  const allProjects = useAppSelector(projectSelectors.selectAll);
  const projectsStatus = useAppSelector((s) => s.projects.status);
  const tasks = useAppSelector(taskSelectors.selectAll);
  const { status, error, total, projectId: loadedProjectId } = useAppSelector((s) => s.tasks);

  const { params, update } = useTaskParams();
  const view: View = params.get("view") === "list" ? "list" : "board";
  const requestedId = params.get("project");
  // Fall back to the first active project if the link points at one that no longer exists.
  const projectId =
    requestedId && allProjects.some((p) => p.id === requestedId) ? requestedId : (activeProjects[0]?.id ?? null);
  const project = allProjects.find((p) => p.id === projectId);
  const readOnly = project?.archived_at != null;

  const statusFilter = (params.get("status") as TaskStatus | null) ?? undefined;
  const priority = (params.get("priority") as TaskPriority | null) ?? undefined;
  const mine = params.get("mine") === "1";
  const overdue = params.get("overdue") === "1";
  const sort = (params.get("sort") as TaskSort | null) ?? "position";
  const q = params.get("q") ?? "";

  // Search is typed locally and pushed to the URL (and the API) after a pause.
  const [searchInput, setSearchInput] = useState(q);
  const debouncedSearch = useDebouncedValue(searchInput, 300);
  // Depends only on the debounced value: reacting to `q` too would write a stale
  // search back into the URL right after "Clear filters".
  useEffect(() => {
    update({ q: debouncedSearch.trim() || null });
  }, [debouncedSearch, update]);

  const query: TaskQuery = useMemo(
    () => ({
      // The board's columns are the statuses, so a status filter only applies to the list.
      status: view === "list" ? statusFilter : undefined,
      priority,
      assignee_id: mine && me ? me.id : undefined,
      overdue,
      q: q || undefined,
      sort,
    }),
    [view, statusFilter, priority, mine, me, overdue, q, sort],
  );

  const load = useCallback(() => {
    if (projectId) void dispatch(fetchTasks({ orgId, projectId, query }));
  }, [dispatch, orgId, projectId, query]);

  useEffect(load, [load]);

  // The open task lives in the URL (?task=) so dashboard links can open it directly.
  const openTaskId = params.get("task");
  const setOpenTaskId = useCallback((id: string | null) => update({ task: id }), [update]);
  const [createStatus, setCreateStatus] = useState<TaskStatus | null>(null);
  const closeDrawer = useCallback(() => setOpenTaskId(null), [setOpenTaskId]);

  async function handleMove(task: Task, move: BoardMove) {
    try {
      await dispatch(
        moveTask({
          orgId,
          taskId: task.id,
          changes: move,
          previous: { status: task.status, position: task.position, updated_at: task.updated_at },
        }),
      ).unwrap();
    } catch (err) {
      toast("error", `Couldn't move ${project ? taskKey(project, task) : "task"}: ${String(err)}`);
    }
  }

  async function quickAdd(status: TaskStatus, title: string) {
    if (!projectId) return;
    try {
      await dispatch(createTask({ orgId, projectId, data: { title, status } })).unwrap();
    } catch (err) {
      toast("error", String(err));
      throw err;
    }
  }

  const filterCount = [statusFilter && view === "list", priority, mine, overdue, q].filter(Boolean).length;
  const clearFilters = () => {
    setSearchInput("");
    update({ status: null, priority: null, mine: null, overdue: null, q: null });
  };

  const showingStale = loadedProjectId !== projectId;

  // A deep-linked task that isn't in the loaded list (filtered out, or brand new): fetch it.
  // It may belong to another project, in which case switch to that project.
  const openTaskLoaded = useAppSelector((s) => !openTaskId || openTaskId in s.tasks.entities);
  useEffect(() => {
    if (!openTaskId || openTaskLoaded || status !== "succeeded" || showingStale) return;
    dispatch(refreshTask({ orgId, taskId: openTaskId }))
      .unwrap()
      .then((t) => {
        if (t.project_id !== projectId) update({ project: t.project_id });
      })
      .catch(() => {
        toast("error", "That task no longer exists or you don't have access to it.");
        closeDrawer();
      });
  }, [openTaskId, openTaskLoaded, status, showingStale, orgId, projectId, dispatch, update, toast, closeDrawer]);

  // ── Empty org: nothing to show tasks for yet.
  if (projectsStatus === "succeeded" && allProjects.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<FolderKanban className="size-6" />}
          title="Create a project first"
          description="Tasks live inside projects. Set one up to start tracking work."
          action={
            <Button icon={<Plus className="size-4" />} onClick={() => navigate("/projects")}>
              Go to projects
            </Button>
          }
        />
      </Card>
    );
  }


  const loading = status === "loading" && (showingStale || tasks.length === 0);

  return (
    <>
      {/* Header: project picker, view toggle, create */}
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {project && <ProjectMark project={project} />}
          <div className="min-w-0">
            <Menu
              align="left"
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-expanded={open}
                  aria-haspopup="menu"
                  className="flex max-w-full items-center gap-1.5 rounded-md py-0.5 pr-1 hover:bg-slate-100"
                >
                  <h1 className="truncate text-2xl font-semibold tracking-tight text-slate-900">
                    {project?.name ?? "Loading…"}
                  </h1>
                  <ChevronDown className="size-5 shrink-0 text-slate-400" />
                </button>
              )}
            >
              {(close) => (
                <div className="max-h-80 min-w-64 overflow-y-auto">
                  <p className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-slate-500">Switch project</p>
                  {activeProjects.map((p) => (
                    <MenuItem
                      key={p.id}
                      active={p.id === projectId}
                      onClick={() => {
                        close();
                        update({ project: p.id, task: null });
                      }}
                    >
                      <ProjectMark project={p} size="sm" />
                      <span className="flex-1 truncate">{p.name}</span>
                      {p.id === projectId && <Check className="size-4 text-indigo-600" />}
                    </MenuItem>
                  ))}
                </div>
              )}
            </Menu>
            <p className="px-0.5 text-sm text-slate-500">
              {status === "succeeded" && !showingStale ? pluralize(total, "task") : " "}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="View">
            {(
              [
                ["board", KanbanSquare, "Board"],
                ["list", List, "List"],
              ] as const
            ).map(([value, Icon, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => update({ view: value === "board" ? null : value })}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors",
                  view === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
                )}
              >
                <Icon className="size-4" />
                {label}
              </button>
            ))}
          </div>
          {project && !readOnly && (
            <Button icon={<Plus className="size-4" />} onClick={() => setCreateStatus("todo")} className="ml-auto lg:ml-0">
              New task
            </Button>
          )}
        </div>
      </div>

      {readOnly && (
        <div className="mb-4 flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">
          <Archive className="size-4" /> This project is archived. Its tasks are read-only.
        </div>
      )}

      {/* Filters */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search tasks"
            aria-label="Search tasks"
            maxLength={200}
            className="h-9 w-full rounded-lg border-0 bg-white pr-3 pl-9 text-sm shadow-sm ring-1 ring-slate-300 ring-inset placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-600"
          />
        </div>
        {view === "list" && (
          <FilterSelect value={statusFilter ?? ""} onChange={(e) => update({ status: e.target.value })} aria-label="Status" className="min-w-32 flex-1 sm:w-auto sm:flex-none">
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_META[s].label}
              </option>
            ))}
          </FilterSelect>
        )}
        <FilterSelect value={priority ?? ""} onChange={(e) => update({ priority: e.target.value })} aria-label="Priority" className="min-w-32 flex-1 sm:w-auto sm:flex-none">
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_META[p].label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect value={sort} onChange={(e) => update({ sort: e.target.value === "position" ? null : e.target.value })} aria-label="Sort" className="min-w-32 flex-1 sm:w-auto sm:flex-none">
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </FilterSelect>
        <div className="flex items-center gap-4 px-1">
          <Checkbox label="Assigned to me" checked={mine} onChange={(e) => update({ mine: e.target.checked ? "1" : null })} />
          <Checkbox label="Overdue" checked={overdue} onChange={(e) => update({ overdue: e.target.checked ? "1" : null })} />
        </div>
        {filterCount > 0 && (
          <Button variant="ghost" size="sm" icon={<X className="size-3.5" />} onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>

      {status === "failed" && error && (
        <div className="mb-4">
          <ErrorBanner message={error} onRetry={load} />
        </div>
      )}

      {view === "board" && !readOnly && sort !== "position" && (
        <p className="mb-3 text-xs text-slate-500">
          Sorted by {SORT_OPTIONS.find((o) => o.value === sort)?.label.toLowerCase()}: drag cards between columns to change status.{" "}
          <button type="button" onClick={() => update({ sort: null })} className="font-medium text-indigo-600 hover:text-indigo-500">
            Switch to manual order
          </button>{" "}
          to reorder within a column.
        </p>
      )}

      {total > TASK_PAGE_SIZE && !showingStale && (
        <p className="mb-3 text-xs text-slate-500">
          Showing the first {TASK_PAGE_SIZE} of {total} tasks. Narrow the filters to see the rest.
        </p>
      )}

      {loading || !project ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="space-y-2 rounded-xl bg-slate-100/70 p-3">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
            </div>
          ))}
        </div>
      ) : view === "board" ? (
        <TaskBoard
          tasks={tasks}
          project={project}
          me={me}
          readOnly={readOnly}
          onOpen={(t) => setOpenTaskId(t.id)}
          sort={sort}
          onMove={handleMove}
          onAdd={(s) => setCreateStatus(s)}
          onQuickAdd={quickAdd}
        />
      ) : tasks.length > 0 ? (
        <TaskList tasks={tasks} project={project} me={me} onOpen={(t) => setOpenTaskId(t.id)} />
      ) : (
        <Card>
          {filterCount > 0 ? (
            <EmptyState
              icon={<Search className="size-6" />}
              title="No tasks match these filters"
              action={
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<ListTodo className="size-6" />}
              title="No tasks yet"
              description="Break the project down into tasks to start tracking progress."
              action={
                !readOnly && (
                  <Button icon={<Plus className="size-4" />} onClick={() => setCreateStatus("todo")}>
                    New task
                  </Button>
                )
              }
            />
          )}
        </Card>
      )}

      {project && (
        <>
          <TaskFormModal
            open={createStatus !== null}
            onClose={() => setCreateStatus(null)}
            project={project}
            initialStatus={createStatus ?? "todo"}
          />
          <TaskDrawer
            taskId={openTaskId}
            project={project}
            readOnly={readOnly}
            onClose={closeDrawer}
          />
        </>
      )}
    </>
  );
}
