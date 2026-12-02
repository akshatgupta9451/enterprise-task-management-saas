import { delay, http } from "msw";
import { describe, expect, it } from "vitest";

import type { Task } from "@/api/types";
import { setupStore } from "@/store";
import { addProject, addTask, db, server, signedInUser } from "@/test/mockApi";
import { fetchTasks, moveTask, taskSelectors } from "./tasksSlice";
import { tokenReceived } from "./authSlice";

async function loadedStore() {
  const me = signedInUser();
  const project = addProject();
  const task = addTask(project, { title: "Write copy", status: "todo", position: 1 });
  const store = setupStore();
  db.tokens.set("t", me.id);
  store.dispatch(tokenReceived("t"));
  await store.dispatch(fetchTasks({ orgId: "org-1", projectId: project.id, query: {} }));
  return { store, task, me };
}

const statusOf = (store: ReturnType<typeof setupStore>, id: string) => taskSelectors.selectById(store.getState(), id)?.status;

describe("tasks slice: optimistic board moves", () => {
  it("moves the card immediately, then keeps the server's version", async () => {
    const { store, task } = await loadedStore();
    const pending = store.dispatch(
      moveTask({ orgId: "org-1", taskId: task.id, changes: { status: "in_progress", position: 5 }, previous: { status: "todo", position: 1, updated_at: task.updated_at } }),
    );
    expect(statusOf(store, task.id)).toBe("in_progress"); // before the response
    expect(store.getState().tasks.pendingMoves[task.id]).toBeDefined();

    await pending;
    expect(statusOf(store, task.id)).toBe("in_progress");
    expect(store.getState().tasks.pendingMoves[task.id]).toBeUndefined();
    expect(store.getState().tasks.revision).toBe(1); // other views know to refresh
  });

  it("reverts when the server refuses", async () => {
    const { store, task, me } = await loadedStore();
    me.readOnlyProjects.push(task.project_id);
    const result = await store.dispatch(
      moveTask({ orgId: "org-1", taskId: task.id, changes: { status: "done" }, previous: { status: "todo", position: 1, updated_at: task.updated_at } }),
    );
    expect(result.type).toBe("tasks/move/rejected");
    expect(result.payload).toBe("You have read-only access to this project");
    expect(statusOf(store, task.id)).toBe("todo");
  });

  it("ignores a late response for a move that was superseded", async () => {
    const { store, task } = await loadedStore();
    // Hold the first PATCH back so its response arrives AFTER the second one's.
    let held = false;
    server.use(
      http.patch("/api/v1/orgs/:org/tasks/:id", async () => {
        if (!held) {
          held = true;
          await delay(80);
        }
        // returning nothing falls through to the regular mock handler
      }),
    );
    const previous = { status: "todo" as const, position: 1, updated_at: task.updated_at };
    const first = store.dispatch(moveTask({ orgId: "org-1", taskId: task.id, changes: { status: "in_progress" }, previous }));
    const second = store.dispatch(moveTask({ orgId: "org-1", taskId: task.id, changes: { status: "done" }, previous }));
    await second;
    expect(statusOf(store, task.id)).toBe("done");
    await first; // arrives late with status "in_progress"...
    expect(statusOf(store, task.id)).toBe("done"); // ...and must not overwrite the newer move
  });
});

describe("tasks slice: loading", () => {
  it("drops a stale list response when a newer request was made", async () => {
    const me = signedInUser();
    const a = addProject({ key: "AAA", name: "A" });
    const b = addProject({ key: "BBB", name: "B" });
    addTask(a, { title: "From A" });
    addTask(b, { title: "From B" });
    const store = setupStore();
    db.tokens.set("t", me.id);
    store.dispatch(tokenReceived("t"));

    // Project A's list answers slowly, so it lands after B's.
    server.use(
      http.get(`/api/v1/orgs/:org/projects/${a.id}/tasks`, async () => {
        await delay(80);
      }),
    );
    const slow = store.dispatch(fetchTasks({ orgId: "org-1", projectId: a.id, query: {} }));
    const fast = store.dispatch(fetchTasks({ orgId: "org-1", projectId: b.id, query: {} }));
    await Promise.all([slow, fast]);

    const titles = taskSelectors.selectAll(store.getState()).map((t: Task) => t.title);
    expect(titles).toEqual(["From B"]);
    expect(store.getState().tasks.projectId).toBe(b.id);
  });
});
