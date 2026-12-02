import type { Task, TaskSort } from "@/api/types";

import { PRIORITIES } from "./taskMeta";

// Server enum order: none < low < medium < high < urgent.
const PRIORITY_RANK = Object.fromEntries([...PRIORITIES].reverse().map((p, i) => [p, i]));

/** Compare timestamps as instants (the wire format's fractional digits can vary). */
const time = (iso: string) => Date.parse(iso);

function compareNullableLast(a: string | null, b: string | null, dir: 1 | -1): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -dir : dir;
}

/**
 * Client-side mirror of the API's `sort` (see backend TaskService._ORDER_BY), including its
 * created_at/id tie-breakers. Lets the board place a dropped card exactly where the server
 * will return it, so nothing jumps when the response arrives.
 */
export function compareTasks(sort: TaskSort): (a: Task, b: Task) => number {
  const primary: (a: Task, b: Task) => number = {
    position: (a: Task, b: Task) => a.position - b.position,
    due_date: (a: Task, b: Task) => compareNullableLast(a.due_date, b.due_date, 1),
    "-due_date": (a: Task, b: Task) => compareNullableLast(a.due_date, b.due_date, -1),
    priority: (a: Task, b: Task) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
    "-priority": (a: Task, b: Task) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority],
    created_at: (a: Task, b: Task) => time(a.created_at) - time(b.created_at),
    "-created_at": (a: Task, b: Task) => time(b.created_at) - time(a.created_at),
    "-updated_at": (a: Task, b: Task) => time(b.updated_at) - time(a.updated_at),
  }[sort];
  return (a, b) => primary(a, b) || time(a.created_at) - time(b.created_at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Position for a card dropped between two neighbours in manual order: the midpoint, or one
 * step past the end. Positions are floats, so no other card needs renumbering.
 */
export function positionBetween(before: Task | undefined, after: Task | undefined): number {
  if (before && after) return (before.position + after.position) / 2;
  if (before) return before.position + 1;
  if (after) return after.position - 1;
  return 1;
}
