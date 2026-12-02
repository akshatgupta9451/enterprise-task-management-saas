import {
  closestCorners,
  defaultDropAnimationSideEffects,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DropAnimation,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  type SortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Plus } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import type { Project, Task, TaskSort, TaskStatus, User } from "@/api/types";
import { Spinner } from "@/components/ui/Spinner";
import { cn } from "@/lib/cn";
import { STATUSES, STATUS_META, taskKey } from "@/lib/taskMeta";
import { compareTasks, positionBetween } from "@/lib/taskSort";
import { useAppSelector } from "@/store/hooks";

import { AssigneeAvatar, DueDate, PriorityIcon } from "./TaskBits";

type Columns = Record<TaskStatus, string[]>;

export interface BoardMove {
  status: TaskStatus;
  /** Present only in manual order, where the drop position is kept. */
  position?: number;
}

interface TaskBoardProps {
  tasks: Task[];
  project: Project | undefined;
  me: User | null;
  sort: TaskSort;
  readOnly: boolean;
  onOpen: (task: Task) => void;
  onMove: (task: Task, move: BoardMove) => void;
  onAdd: (status: TaskStatus) => void;
  onQuickAdd: (status: TaskStatus, title: string) => Promise<void>;
}

const COLUMN_PREFIX = "column:";
const columnId = (s: TaskStatus) => `${COLUMN_PREFIX}${s}`;
const isColumnId = (id: UniqueIdentifier) => String(id).startsWith(COLUMN_PREFIX);

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Group by status, each column in the order the API's `sort` would return it. */
function groupTasks(tasks: Task[], sort: TaskSort): Columns {
  const cmp = compareTasks(sort);
  const columns = Object.fromEntries(STATUSES.map((s) => [s, [] as Task[]])) as Record<TaskStatus, Task[]>;
  for (const t of tasks) columns[t.status].push(t);
  return Object.fromEntries(STATUSES.map((s) => [s, columns[s].sort(cmp).map((t) => t.id)])) as Columns;
}

function findColumn(columns: Columns, id: UniqueIdentifier): TaskStatus | undefined {
  if (isColumnId(id)) return String(id).slice(COLUMN_PREFIX.length) as TaskStatus;
  return STATUSES.find((s) => columns[s].includes(String(id)));
}

// Pointer first (precise for mouse/touch); keyboard has no pointer, so fall back to corners.
const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : closestCorners(args);
};

/** Fixed sorts: cards in a column don't make room, since their order can't be changed by hand. */
const noReorderStrategy: SortingStrategy = () => null;

const dropAnimation: DropAnimation = {
  duration: 220,
  easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: "0.35" } } }),
};

// ── Card ──────────────────────────────────────────────────────────────────────

interface CardBodyProps {
  task: Task;
  project: Project | undefined;
  me: User | null;
  saving?: boolean;
}

const CardBody = memo(function CardBody({ task, project, me, saving }: CardBodyProps) {
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-400">{taskKey(project, task)}</span>
        <span className="flex items-center gap-1.5">
          {saving && <Spinner className="size-3 text-slate-400" />}
          <PriorityIcon priority={task.priority} />
        </span>
      </div>
      <p
        className={cn(
          "mt-1.5 line-clamp-3 text-sm font-medium text-slate-800",
          task.status === "done" && "text-slate-500 line-through decoration-slate-300",
        )}
      >
        {task.title}
      </p>
      <div className="mt-3 flex min-h-5 items-center justify-between gap-2">
        <DueDate task={task} />
        <span className="ml-auto">
          <AssigneeAvatar assigneeId={task.assignee_id} me={me} size="xs" />
        </span>
      </div>
    </>
  );
});

const CARD = "w-full rounded-lg border border-slate-200 bg-white p-3 text-left shadow-xs";

function SortableCard({
  task,
  project,
  me,
  disabled,
  saving,
  dragging,
  onOpen,
}: CardBodyProps & { disabled: boolean; dragging: boolean; onOpen: () => void }) {
  const reduceMotion = prefersReducedMotion();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled,
    transition: reduceMotion ? null : { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  });

  // Space picks up (dnd-kit's keyboard sensor); Enter opens the task.
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Enter" && !dragging) {
      e.preventDefault();
      onOpen();
      return;
    }
    listeners?.onKeyDown?.(e);
  }

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onKeyDown={onKeyDown}
      onClick={onOpen}
      aria-label={`${taskKey(project, task)}: ${task.title}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        CARD,
        "relative cursor-pointer touch-manipulation outline-none select-none",
        "transition-[box-shadow,border-color,translate] duration-150 hover:-translate-y-px hover:border-slate-300 hover:shadow-md",
        "focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-1",
        !disabled && "cursor-grab active:cursor-grabbing",
        // The card being dragged stays in the list as a ghost marking where it will land.
        isDragging && "z-0 border-dashed border-indigo-300 bg-indigo-50/60 shadow-none hover:translate-y-0 [&>*]:opacity-0",
      )}
    >
      <CardBody task={task} project={project} me={me} saving={saving} />
    </div>
  );
}

// ── Column ────────────────────────────────────────────────────────────────────

function QuickAdd({ status, onSubmit }: { status: TaskStatus; onSubmit: (status: TaskStatus, title: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);

  async function submit() {
    const value = title.trim();
    if (!value || saving) return;
    setSaving(true);
    try {
      await onSubmit(status, value);
      setTitle(""); // stay open for the next one
      ref.current?.focus();
    } catch {
      // The page reports the error; keep the text so it can be retried.
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-slate-500 transition-colors hover:bg-white hover:text-slate-800"
      >
        <Plus className="size-4" /> Add task
      </button>
    );
  }

  return (
    <div className="animate-scale-in rounded-lg bg-white p-2 shadow-sm ring-1 ring-indigo-300">
      <textarea
        ref={ref}
        rows={2}
        maxLength={500}
        value={title}
        disabled={saving}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void submit();
          } else if (e.key === "Escape") {
            setOpen(false);
            setTitle("");
          }
        }}
        onBlur={() => !title.trim() && setOpen(false)}
        placeholder="What needs to be done?"
        aria-label={`New task in ${STATUS_META[status].label}`}
        className="block w-full resize-none border-0 p-1 text-sm text-slate-900 placeholder:text-slate-400 focus:ring-0"
      />
      <div className="mt-1 flex items-center justify-between px-1">
        <span className="text-[11px] text-slate-400">Enter to add · Esc to close</span>
        {saving && <Spinner className="size-3.5 text-indigo-600" />}
      </div>
    </div>
  );
}

interface ColumnProps {
  status: TaskStatus;
  ids: string[];
  tasksById: Map<string, Task>;
  project: Project | undefined;
  me: User | null;
  readOnly: boolean;
  activeId: string | null;
  highlighted: boolean;
  pending: Record<string, string>;
  reorderable: boolean;
  onOpen: (task: Task) => void;
  onAdd: (status: TaskStatus) => void;
  onQuickAdd: (status: TaskStatus, title: string) => Promise<void>;
}

function Column({
  status,
  ids,
  tasksById,
  project,
  me,
  readOnly,
  activeId,
  highlighted,
  pending,
  reorderable,
  onOpen,
  onAdd,
  onQuickAdd,
}: ColumnProps) {
  const { setNodeRef } = useDroppable({ id: columnId(status), disabled: readOnly });
  const meta = STATUS_META[status];

  return (
    <section
      aria-label={meta.label}
      className={cn(
        "flex w-[17.5rem] shrink-0 flex-col rounded-xl bg-slate-100/80 transition-[background-color,box-shadow] duration-200 lg:w-auto lg:min-w-0 lg:flex-1",
        highlighted && "bg-indigo-50/80 ring-2 ring-indigo-200 ring-inset",
      )}
    >
      <header className="flex items-center justify-between px-3 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <span className={cn("size-2 rounded-full", meta.dot)} />
          <h3 className="text-xs font-semibold tracking-wide text-slate-600 uppercase">{meta.label}</h3>
          <span className="rounded-full bg-white px-1.5 text-xs font-medium text-slate-500 tabular-nums ring-1 ring-slate-200">
            {ids.length}
          </span>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={() => onAdd(status)}
            aria-label={`Create task in ${meta.label}`}
            title="Create task"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-white hover:text-slate-700"
          >
            <Plus className="size-4" />
          </button>
        )}
      </header>

      <SortableContext id={columnId(status)} items={ids} strategy={reorderable ? verticalListSortingStrategy : noReorderStrategy}>
        <div ref={setNodeRef} className="flex min-h-[8rem] flex-1 flex-col gap-2 px-2 pb-2">
          {ids.map((id) => {
            const task = tasksById.get(id);
            if (!task) return null;
            return (
              <SortableCard
                key={id}
                task={task}
                project={project}
                me={me}
                disabled={readOnly}
                dragging={activeId !== null}
                saving={id in pending}
                onOpen={() => onOpen(task)}
              />
            );
          })}
          {ids.length === 0 && (
            <div
              className={cn(
                "flex flex-1 items-center justify-center rounded-lg border-2 border-dashed px-3 py-8 text-center text-xs transition-colors",
                highlighted ? "border-indigo-300 text-indigo-500" : "border-slate-200 text-slate-400",
              )}
            >
              {readOnly ? "No tasks" : activeId ? "Drop here" : "No tasks yet"}
            </div>
          )}
        </div>
      </SortableContext>

      {!readOnly && (
        <div className="px-2 pb-2">
          <QuickAdd status={status} onSubmit={onQuickAdd} />
        </div>
      )}
    </section>
  );
}

// ── Board ─────────────────────────────────────────────────────────────────────

/**
 * Kanban board. Drag with mouse, touch (press and hold) or keyboard (Space to pick up,
 * arrows to move, Space to drop, Esc to cancel). Dropping updates the status, and in
 * manual order also the card's position. Other sorts place the card where the server
 * will order it.
 */
export function TaskBoard({ tasks, project, me, sort, readOnly, onOpen, onMove, onAdd, onQuickAdd }: TaskBoardProps) {
  const pending = useAppSelector((s) => s.tasks.pendingMoves);
  const reorderable = sort === "position";
  const tasksById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const grouped = useMemo(() => groupTasks(tasks, sort), [tasks, sort]);

  // While dragging, columns are a local draft so cards can shift around before the drop.
  const [draft, setDraft] = useState<Columns | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const origin = useRef<{ status: TaskStatus; index: number } | null>(null);
  // Browsers can fire a click on mouseup after a drag; don't let it open the task.
  const lastDragEnd = useRef(0);
  const open = (task: Task) => {
    if (Date.now() - lastDragEnd.current > 250) onOpen(task);
  };
  const columns = draft ?? grouped;
  const activeTask = activeId ? tasksById.get(activeId) : undefined;
  const overColumn = activeId && draft ? findColumn(draft, activeId) : undefined;

  // Left/Right jump to the neighbouring column; Up/Down move within it (dnd-kit's default).
  // The default getter alone picks "whatever is nearest that way", which in a tall column
  // is often the card below rather than the next column.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const keyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
    const { active, droppableRects, collisionRect } = args.context;
    const current = draftRef.current;
    if ((event.code === "ArrowLeft" || event.code === "ArrowRight") && active && current && collisionRect) {
      event.preventDefault();
      const from = findColumn(current, active.id);
      const next = from && STATUSES[STATUSES.indexOf(from) + (event.code === "ArrowRight" ? 1 : -1)];
      const rect = next && droppableRects.get(columnId(next));
      if (!rect) return args.currentCoordinates; // already at the edge
      return { x: rect.left + (rect.width - collisionRect.width) / 2, y: rect.top + 4 };
    }
    return sortableKeyboardCoordinates(event, args);
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), // a plain click still opens the task
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }), // swipes still scroll
    useSensor(KeyboardSensor, {
      coordinateGetter: keyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  function onDragStart({ active }: DragStartEvent) {
    const status = findColumn(grouped, active.id);
    if (!status) return;
    origin.current = { status, index: grouped[status].indexOf(String(active.id)) };
    setActiveId(String(active.id));
    setDraft(grouped);
  }

  function onDragOver({ active, over }: DragOverEvent) {
    if (!over || !draft) return;
    const from = findColumn(draft, active.id);
    const to = findColumn(draft, over.id);
    if (!from || !to || from === to) return;

    const id = String(active.id);
    const target = draft[to];
    let index: number;
    if (reorderable) {
      // Insert above or below the card being hovered, or at the end of an empty column.
      const overIndex = target.indexOf(String(over.id));
      const translated = active.rect.current.translated;
      const below = translated && translated.top > over.rect.top + over.rect.height / 2;
      index = overIndex >= 0 ? overIndex + (below ? 1 : 0) : target.length;
    } else {
      // Fixed sort: preview the slot the server will put it in.
      const moved = { ...tasksById.get(id)!, status: to, updated_at: new Date().toISOString() };
      const cmp = compareTasks(sort);
      index = target.findIndex((other) => cmp(moved, tasksById.get(other)!) < 0);
      if (index === -1) index = target.length;
    }
    setDraft({
      ...draft,
      [from]: draft[from].filter((x) => x !== id),
      [to]: [...target.slice(0, index), id, ...target.slice(index)],
    });
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const id = String(active.id);
    const task = tasksById.get(id);
    const start = origin.current;
    let final = draft;
    reset();
    if (!final || !task || !start || !over) return;

    const status = findColumn(final, id);
    if (!status) return;

    // Reorder within the column the card ended up in.
    if (reorderable && !isColumnId(over.id)) {
      const list = final[status];
      const from = list.indexOf(id);
      const to = list.indexOf(String(over.id));
      if (to >= 0 && from !== to) final = { ...final, [status]: arrayMove(list, from, to) };
    }

    const list = final[status];
    const index = list.indexOf(id);
    if (status === start.status && (!reorderable || index === start.index)) return; // nothing changed

    if (reorderable) {
      const before = tasksById.get(list[index - 1]);
      const after = tasksById.get(list[index + 1]);
      onMove(task, { status, position: positionBetween(before, after) });
    } else {
      onMove(task, { status });
    }
  }

  function reset() {
    lastDragEnd.current = Date.now();
    setActiveId(null);
    setDraft(null);
    origin.current = null;
  }

  // Screen-reader narration in task keys and column names rather than raw ids.
  const label = (id: UniqueIdentifier) => {
    const t = tasksById.get(String(id));
    return t ? taskKey(project, t) : "task";
  };
  const where = (id: UniqueIdentifier | undefined) => {
    if (!id || !draft) return "";
    const status = findColumn(draft, id);
    if (!status) return "";
    const pos = isColumnId(id) ? draft[status].length : draft[status].indexOf(String(id)) + 1;
    return `${STATUS_META[status].label}, position ${pos} of ${draft[status].length}`;
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${label(active.id)}. Use arrow keys to move, Space to drop, Escape to cancel.`,
    onDragOver: ({ active, over }) => (over ? `${label(active.id)} is over ${where(over.id)}.` : `${label(active.id)} is no longer over a column.`),
    onDragEnd: ({ active, over }) => (over ? `Dropped ${label(active.id)} in ${where(active.id) || where(over.id)}.` : `Dropped ${label(active.id)}.`),
    onDragCancel: ({ active }) => `Cancelled. ${label(active.id)} returned to where it was.`,
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: "Press Enter to open. To move, press Space, use the arrow keys, then press Space again to drop or Escape to cancel.",
        },
      }}
    >
      {/* Columns scroll sideways on small screens and share the width on large ones. */}
      <div className="-mx-4 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
        <div className="flex min-h-[65vh] gap-3 lg:gap-4">
          {STATUSES.map((status) => (
            <Column
              key={status}
              status={status}
              ids={columns[status]}
              tasksById={tasksById}
              project={project}
              me={me}
              readOnly={readOnly}
              activeId={activeId}
              highlighted={overColumn === status && origin.current?.status !== status}
              pending={pending}
              reorderable={reorderable}
              onOpen={open}
              onAdd={onAdd}
              onQuickAdd={onQuickAdd}
            />
          ))}
        </div>
      </div>

      {/* The lifted card that follows the pointer. */}
      <DragOverlay dropAnimation={prefersReducedMotion() ? null : dropAnimation}>
        {activeTask && (
          <div className={cn(CARD, "rotate-[1.5deg] cursor-grabbing border-indigo-200 shadow-xl ring-1 ring-indigo-500/10 motion-reduce:rotate-0")}>
            <CardBody task={activeTask} project={project} me={me} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
