import { afterEach, describe, expect, it, vi } from "vitest";

import type { Task } from "@/api/types";
import { daysFromToday, formatDueDate, isOverdue, parseISODate } from "./format";
import { compareTasks, positionBetween } from "./taskSort";

const task = (overrides: Partial<Task>): Task =>
  ({
    id: "t",
    status: "todo",
    priority: "none",
    due_date: null,
    position: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  }) as Task;

describe("compareTasks mirrors the API's sort orders", () => {
  it("due date ascending puts undated tasks last", () => {
    const tasks = [task({ id: "none" }), task({ id: "late", due_date: "2026-03-01" }), task({ id: "soon", due_date: "2026-01-05" })];
    expect([...tasks].sort(compareTasks("due_date")).map((t) => t.id)).toEqual(["soon", "late", "none"]);
    expect([...tasks].sort(compareTasks("-due_date")).map((t) => t.id)).toEqual(["late", "soon", "none"]);
  });

  it("priority follows the enum order none < low < medium < high < urgent", () => {
    const tasks = (["medium", "urgent", "none", "low", "high"] as const).map((p) => task({ id: p, priority: p }));
    expect([...tasks].sort(compareTasks("-priority")).map((t) => t.id)).toEqual(["urgent", "high", "medium", "low", "none"]);
  });

  it("breaks ties by creation time, then id (stable pagination)", () => {
    const tasks = [
      task({ id: "b", created_at: "2026-01-01T00:00:00Z" }),
      task({ id: "a", created_at: "2026-01-01T00:00:00Z" }),
      task({ id: "c", created_at: "2025-12-31T00:00:00Z" }),
    ];
    expect([...tasks].sort(compareTasks("position")).map((t) => t.id)).toEqual(["c", "a", "b"]);
  });

  it("compares timestamps as instants, not strings", () => {
    const a = task({ id: "a", created_at: "2026-01-01T10:00:00.5Z" });
    const b = task({ id: "b", created_at: "2026-01-01T10:00:00.25Z" }); // earlier, but sorts later as text
    expect([a, b].sort(compareTasks("created_at")).map((t) => t.id)).toEqual(["b", "a"]);
  });
});

describe("positionBetween", () => {
  it("picks the midpoint, or steps past an end", () => {
    expect(positionBetween(task({ position: 1 }), task({ position: 2 }))).toBe(1.5);
    expect(positionBetween(task({ position: 4 }), undefined)).toBe(5);
    expect(positionBetween(undefined, task({ position: 4 }))).toBe(3);
    expect(positionBetween(undefined, undefined)).toBe(1);
  });
});

describe("dates", () => {
  afterEach(() => vi.useRealTimers());

  it("parses YYYY-MM-DD as a local date (no off-by-one from UTC)", () => {
    const d = parseISODate("2026-12-04");
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 4]);
  });

  it("describes due dates relative to today", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 2, 15, 0)); // Wed 2 Dec 2026, afternoon
    expect(daysFromToday("2026-12-04")).toBe(2);
    expect(formatDueDate("2026-12-02")).toBe("Today");
    expect(formatDueDate("2026-12-03")).toBe("Tomorrow");
    expect(formatDueDate("2026-12-01")).toBe("Yesterday");
  });

  it("is overdue only when past due and not done", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 2, 9, 0));
    expect(isOverdue({ due_date: "2026-12-01", status: "todo" })).toBe(true);
    expect(isOverdue({ due_date: "2026-12-01", status: "done" })).toBe(false);
    expect(isOverdue({ due_date: "2026-12-02", status: "todo" })).toBe(false); // due today isn't overdue
    expect(isOverdue({ due_date: null, status: "todo" })).toBe(false);
  });
});
