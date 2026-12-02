import { describe, expect, it } from "vitest";

import type { AppNotification } from "@/api/types";
import reducer, { notificationReceived, readStateSynced } from "./notificationsSlice";

const base = reducer(undefined, { type: "init" });
const inOrg = { ...base, orgId: "org-1" };

function note(id: string, overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id,
    org_id: "org-1",
    type: "task_assigned",
    actor_id: "u2",
    project_id: "p1",
    task_id: "t1",
    comment_id: null,
    data: { task_key: "WEB-1", task_title: "Write copy", actor_name: "Alice" },
    read_at: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("notifications slice", () => {
  it("counts a pushed notification once, even if delivered twice", () => {
    let state = reducer(inOrg, notificationReceived(note("n1")));
    state = reducer(state, notificationReceived(note("n1")));
    expect(state.ids).toEqual(["n1"]);
    expect(state.unreadCount).toBe(1);
    expect(state.lastReceived?.id).toBe("n1");
  });

  it("ignores pushes for another organization", () => {
    const state = reducer(inOrg, notificationReceived(note("n1", { org_id: "org-2" })));
    expect(state.ids).toEqual([]);
    expect(state.unreadCount).toBe(0);
  });

  it("keeps newest first", () => {
    let state = reducer(inOrg, notificationReceived(note("old", { created_at: "2026-01-01T00:00:00Z" })));
    state = reducer(state, notificationReceived(note("new", { created_at: "2026-02-01T00:00:00Z" })));
    expect(state.ids).toEqual(["new", "old"]);
  });

  it("syncs read state from another tab, trusting the server's unread count", () => {
    let state = reducer(inOrg, notificationReceived(note("n1")));
    state = reducer(state, notificationReceived(note("n2")));
    state = reducer(state, readStateSynced({ type: "read_state", org_id: "org-1", ids: ["n1"], read: true, unread_count: 1 }));
    expect(state.entities.n1.read_at).not.toBeNull();
    expect(state.entities.n2.read_at).toBeNull();
    expect(state.unreadCount).toBe(1);

    state = reducer(state, readStateSynced({ type: "read_state", org_id: "org-1", ids: null, read: true, unread_count: 0 }));
    expect(Object.values(state.entities).every((n) => n.read_at)).toBe(true);
    expect(state.unreadCount).toBe(0);
  });
});
