import { createEntityAdapter, createSlice, type EntityState } from "@reduxjs/toolkit";

import { tasksApi } from "@/api/endpoints";
import type { Task, TaskCreate, TaskQuery, TaskStatus, TaskUpdate, UUID } from "@/api/types";

import { apiThunk, type LoadStatus } from "./apiThunk";
import { orgSwitched } from "./orgSlice";

/** The backend's maximum page size; the board loads one page per project. */
export const TASK_PAGE_SIZE = 200;

// No sortComparer: keep the order the server returned for the chosen `sort`.
const adapter = createEntityAdapter<Task>();

interface TasksState extends EntityState<Task, UUID> {
  /** Project whose tasks are loaded. */
  projectId: UUID | null;
  status: LoadStatus;
  error: string | null;
  total: number;
  /** Latest fetch; older responses that arrive late are ignored. */
  requestId: string | null;
  /** Bumped by every successful task write, so other views (the dashboard) know to refetch. */
  revision: number;
  /** Task id -> request id of its latest in-flight move; only that one may apply or revert. */
  pendingMoves: Record<UUID, string>;
}

const initialState: TasksState = adapter.getInitialState({
  projectId: null,
  status: "idle",
  error: null,
  total: 0,
  requestId: null,
  revision: 0,
  pendingMoves: {},
});

export const fetchTasks = apiThunk(
  "tasks/fetch",
  ({ orgId, projectId, query }: { orgId: UUID; projectId: UUID; query: TaskQuery }) =>
    tasksApi.list(orgId, projectId, { ...query, limit: TASK_PAGE_SIZE }),
);

export const createTask = apiThunk(
  "tasks/create",
  ({ orgId, projectId, data }: { orgId: UUID; projectId: UUID; data: TaskCreate }) =>
    tasksApi.create(orgId, projectId, data),
);

export const updateTask = apiThunk(
  "tasks/update",
  ({ orgId, taskId, changes }: { orgId: UUID; taskId: UUID; changes: TaskUpdate }) =>
    tasksApi.update(orgId, taskId, changes),
);

export const assignTask = apiThunk(
  "tasks/assign",
  ({ orgId, taskId, assigneeId }: { orgId: UUID; taskId: UUID; assigneeId: UUID | null }) =>
    tasksApi.assign(orgId, taskId, assigneeId),
);

/** Optimistic: the card moves immediately and snaps back if the server refuses. */
export const changeTaskStatus = apiThunk(
  "tasks/changeStatus",
  ({ orgId, taskId, status }: { orgId: UUID; taskId: UUID; status: TaskStatus; previous: TaskStatus }) =>
    tasksApi.setStatus(orgId, taskId, status),
);

/**
 * Optimistic board move: new status and/or manual-order position in one PATCH. The card is
 * also stamped as just updated (the server will do the same), so "recently updated" ordering
 * doesn't jump when the response lands. If the same card is moved again before the first
 * response arrives, only the newest move is applied.
 */
export const moveTask = apiThunk(
  "tasks/move",
  ({
    orgId,
    taskId,
    changes,
  }: {
    orgId: UUID;
    taskId: UUID;
    changes: Pick<Task, "status"> & Partial<Pick<Task, "position">>;
    previous: Pick<Task, "status" | "position" | "updated_at">;
  }) => tasksApi.update(orgId, taskId, changes),
);

/** Re-read one task: after someone else changed it (realtime), or to open a deep link. */
export const refreshTask = apiThunk("tasks/refresh", ({ orgId, taskId }: { orgId: UUID; taskId: UUID }) =>
  tasksApi.get(orgId, taskId),
);

export const deleteTask = apiThunk("tasks/delete", ({ orgId, taskId }: { orgId: UUID; taskId: UUID }) =>
  tasksApi.remove(orgId, taskId),
);

const tasksSlice = createSlice({
  name: "tasks",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(orgSwitched, () => initialState)
      .addCase(fetchTasks.pending, (state, action) => {
        if (state.projectId !== action.meta.arg.projectId) {
          adapter.removeAll(state);
          state.projectId = action.meta.arg.projectId;
          state.total = 0;
        }
        state.status = "loading";
        state.error = null;
        state.requestId = action.meta.requestId;
      })
      .addCase(fetchTasks.fulfilled, (state, action) => {
        if (action.meta.requestId !== state.requestId) return;
        adapter.setAll(state, action.payload.items);
        state.total = action.payload.total;
        state.status = "succeeded";
      })
      .addCase(fetchTasks.rejected, (state, action) => {
        if (action.meta.requestId !== state.requestId) return;
        state.status = "failed";
        state.error = action.payload ?? "Failed to load tasks";
      })
      .addCase(createTask.fulfilled, (state, action) => {
        if (action.payload.project_id !== state.projectId) return;
        adapter.addOne(state, action.payload);
        state.total += 1;
      })
      .addCase(changeTaskStatus.pending, (state, action) => {
        const { taskId, status } = action.meta.arg;
        adapter.updateOne(state, { id: taskId, changes: { status } });
      })
      .addCase(moveTask.pending, (state, action) => {
        const { taskId, changes } = action.meta.arg;
        state.pendingMoves[taskId] = action.meta.requestId;
        adapter.updateOne(state, { id: taskId, changes: { ...changes, updated_at: new Date().toISOString() } });
      })
      .addCase(moveTask.fulfilled, (state, action) => {
        const { taskId } = action.meta.arg;
        if (state.pendingMoves[taskId] !== action.meta.requestId) return; // superseded
        delete state.pendingMoves[taskId];
        adapter.upsertOne(state, action.payload);
      })
      .addCase(moveTask.rejected, (state, action) => {
        const { taskId, previous } = action.meta.arg;
        if (state.pendingMoves[taskId] !== action.meta.requestId) return;
        delete state.pendingMoves[taskId];
        adapter.updateOne(state, { id: taskId, changes: previous });
      })
      .addCase(refreshTask.fulfilled, (state, action) => {
        // Only for the project on screen (a task assigned to you there appears on the board),
        // and never overwrite a card the user is moving right now.
        const t = action.payload;
        if (t.project_id !== state.projectId || t.id in state.pendingMoves) return;
        if (!(t.id in state.entities)) state.total += 1;
        adapter.upsertOne(state, t);
      })
      .addCase(changeTaskStatus.rejected, (state, action) => {
        const { taskId, previous } = action.meta.arg;
        adapter.updateOne(state, { id: taskId, changes: { status: previous } });
      })
      .addCase(deleteTask.fulfilled, (state, action) => {
        // The server soft-deletes subtasks too; mirror that for any that are loaded.
        const removed = new Set([action.meta.arg.taskId]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const task of Object.values(state.entities)) {
            if (task.parent_task_id && removed.has(task.parent_task_id) && !removed.has(task.id)) {
              removed.add(task.id);
              grew = true;
            }
          }
        }
        const loaded = [...removed].filter((id) => id in state.entities);
        adapter.removeMany(state, loaded);
        state.total = Math.max(0, state.total - loaded.length);
      });
    for (const thunk of [updateTask, assignTask, changeTaskStatus]) {
      builder.addCase(thunk.fulfilled, (state, action) => {
        adapter.upsertOne(state, action.payload);
      });
    }
    builder.addMatcher(
      (action) =>
        [createTask, updateTask, assignTask, changeTaskStatus, moveTask, deleteTask].some((t) => t.fulfilled.match(action)),
      (state) => {
        state.revision += 1;
      },
    );
  },
});

export const taskSelectors = adapter.getSelectors<{ tasks: TasksState }>((s) => s.tasks);
export default tasksSlice.reducer;
