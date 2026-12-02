import type { AppNotification } from "@/api/types";

import { STATUS_META } from "./taskMeta";

/** "Alice", "assigned you", "WEB-4" — split so the UI can bold the actor and key. */
export function describeNotification(n: AppNotification): { actor: string; action: string; target: string; detail?: string } {
  const actor = n.data.actor_name ?? "Someone";
  const target = n.data.task_key ?? "a task";
  switch (n.type) {
    case "task_assigned":
      return { actor, action: "assigned you", target, detail: n.data.task_title };
    case "task_status_changed": {
      const to = n.data.new_status ? STATUS_META[n.data.new_status].label : "a new status";
      return { actor, action: "moved", target: `${target} to ${to}`, detail: n.data.task_title };
    }
    case "task_commented":
      return { actor, action: "commented on", target, detail: n.data.comment_excerpt ? `“${n.data.comment_excerpt}”` : n.data.task_title };
    default:
      return { actor, action: "updated", target, detail: n.data.task_title };
  }
}

/** One-line version for toasts and the page title. */
export function notificationSentence(n: AppNotification): string {
  const { actor, action, target } = describeNotification(n);
  return `${actor} ${action} ${target}`;
}

export function notificationHref(n: AppNotification): string | null {
  if (!n.project_id || !n.task_id) return null;
  return `/tasks?project=${n.project_id}&task=${n.task_id}`;
}
