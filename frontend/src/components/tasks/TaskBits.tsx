import { CalendarDays } from "lucide-react";

import type { Task, TaskPriority, TaskStatus, User } from "@/api/types";
import { Avatar, Badge } from "@/components/ui/Display";
import { cn } from "@/lib/cn";
import { daysFromToday, formatDueDate, isOverdue } from "@/lib/format";
import { PRIORITY_META, STATUS_META } from "@/lib/taskMeta";

export function StatusBadge({ status }: { status: TaskStatus }) {
  const meta = STATUS_META[status];
  return (
    <Badge className={meta.badge}>
      <span className={cn("size-1.5 rounded-full", meta.dot)} />
      {meta.label}
    </Badge>
  );
}

export function PriorityIcon({ priority, className }: { priority: TaskPriority; className?: string }) {
  const { bars, label } = PRIORITY_META[priority];
  if (priority === "urgent") {
    return (
      <span
        title={label}
        className={cn("inline-flex size-4 items-center justify-center rounded-sm bg-red-500 text-[10px] font-bold text-white", className)}
      >
        !
      </span>
    );
  }
  return (
    <span title={label} className={cn("inline-flex h-4 items-end gap-[2px]", className)} aria-label={label}>
      {[1, 2, 3].map((i) => (
        <span
          key={i}
          className={cn("w-[3px] rounded-sm", i <= bars ? "bg-slate-700" : "bg-slate-300")}
          style={{ height: `${4 + i * 3}px` }}
        />
      ))}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return (
    <Badge className={PRIORITY_META[priority].badge}>
      <PriorityIcon priority={priority} className="scale-75" />
      {PRIORITY_META[priority].label}
    </Badge>
  );
}

export function DueDate({ task, className }: { task: Pick<Task, "due_date" | "status">; className?: string }) {
  if (!task.due_date) return null;
  const overdue = isOverdue(task);
  const soon = !overdue && task.status !== "done" && daysFromToday(task.due_date) <= 2;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs whitespace-nowrap",
        overdue ? "font-medium text-red-600" : soon ? "text-amber-700" : "text-slate-500",
        className,
      )}
      title={overdue ? "Overdue" : undefined}
    >
      <CalendarDays className="size-3.5" />
      {formatDueDate(task.due_date)}
    </span>
  );
}

/**
 * The API only exposes the current user's profile, so other assignees are shown
 * as an anonymous teammate.
 */
export function AssigneeAvatar({ assigneeId, me, size = "sm" }: { assigneeId: string | null; me: User | null; size?: "xs" | "sm" }) {
  if (!assigneeId) {
    return (
      <span
        title="Unassigned"
        className={cn(
          "inline-flex shrink-0 rounded-full border border-dashed border-slate-300",
          size === "xs" ? "size-5" : "size-7",
        )}
      />
    );
  }
  const isMe = me?.id === assigneeId;
  return (
    <span title={isMe ? `Assigned to you` : "Assigned to a teammate"} className="inline-flex">
      <Avatar name={isMe && me ? me.full_name : "Team member"} seed={assigneeId} size={size} />
    </span>
  );
}

export function assigneeLabel(assigneeId: string | null, me: User | null): string {
  if (!assigneeId) return "Unassigned";
  return me?.id === assigneeId ? `${me.full_name} (you)` : "Another teammate";
}
