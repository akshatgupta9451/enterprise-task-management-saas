import type { OrgRole, Project, Task, TaskPriority, TaskSort, TaskStatus } from "@/api/types";

export const STATUSES: TaskStatus[] = ["todo", "in_progress", "in_review", "done"];

/**
 * Statuses are an ordered workflow, so they share one blue ramp, light (not started)
 * to dark (done). Validated as an ordinal ramp against the white surface; used by
 * badges, board columns and charts alike so a status always looks the same.
 */
export const STATUS_META: Record<TaskStatus, { label: string; hex: string; dot: string; badge: string; bar: string }> = {
  todo: { label: "To do", hex: "#86b6ef", dot: "bg-[#86b6ef]", badge: "bg-slate-100 text-slate-700", bar: "bg-[#86b6ef]" },
  in_progress: { label: "In progress", hex: "#5598e7", dot: "bg-[#5598e7]", badge: "bg-slate-100 text-slate-700", bar: "bg-[#5598e7]" },
  in_review: { label: "In review", hex: "#256abf", dot: "bg-[#256abf]", badge: "bg-slate-100 text-slate-700", bar: "bg-[#256abf]" },
  done: { label: "Done", hex: "#104281", dot: "bg-[#104281]", badge: "bg-slate-100 text-slate-700", bar: "bg-[#104281]" },
};

/** Chart colors from the validated reference palette (see the dataviz skill). */
export const CHART_COLORS = {
  series1: "#2a78d6",
  series2: "#eb6834",
  /** De-emphasis line for sparklines. */
  muted: "#a8b3c4",
  grid: "#eef1f5",
  critical: "#d03b3b",
} as const;

/** Highest first, the order people scan them in. */
export const PRIORITIES: TaskPriority[] = ["urgent", "high", "medium", "low", "none"];

export const PRIORITY_META: Record<TaskPriority, { label: string; badge: string; bars: number }> = {
  urgent: { label: "Urgent", badge: "bg-red-50 text-red-700 ring-red-600/20", bars: 4 },
  high: { label: "High", badge: "bg-orange-50 text-orange-700 ring-orange-600/20", bars: 3 },
  medium: { label: "Medium", badge: "bg-yellow-50 text-yellow-800 ring-yellow-600/20", bars: 2 },
  low: { label: "Low", badge: "bg-sky-50 text-sky-700 ring-sky-600/20", bars: 1 },
  none: { label: "No priority", badge: "bg-slate-50 text-slate-500 ring-slate-500/10", bars: 0 },
};

export const SORT_OPTIONS: { value: TaskSort; label: string }[] = [
  { value: "position", label: "Manual order" },
  { value: "due_date", label: "Due date (soonest)" },
  { value: "-due_date", label: "Due date (latest)" },
  { value: "-priority", label: "Priority (highest)" },
  { value: "priority", label: "Priority (lowest)" },
  { value: "-created_at", label: "Newest" },
  { value: "created_at", label: "Oldest" },
  { value: "-updated_at", label: "Recently updated" },
];

export const ORG_ROLE_LABEL: Record<OrgRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  guest: "Guest",
};

export function taskKey(project: Pick<Project, "key"> | undefined, task: Pick<Task, "number">): string {
  return project ? `${project.key}-${task.number}` : `#${task.number}`;
}
