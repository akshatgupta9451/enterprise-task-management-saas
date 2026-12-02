import { createEntityAdapter, createSlice, type EntityState, type PayloadAction } from "@reduxjs/toolkit";

import { notificationsApi } from "@/api/endpoints";
import type { ConnectionStatus } from "@/api/realtime";
import type { AppNotification, RealtimeEvent, UUID } from "@/api/types";

import { apiThunk, type LoadStatus } from "./apiThunk";
import { orgSwitched } from "./orgSlice";

const adapter = createEntityAdapter<AppNotification>({
  sortComparer: (a, b) => b.created_at.localeCompare(a.created_at),
});

interface NotificationsState extends EntityState<AppNotification, UUID> {
  /** Org these notifications belong to; pushes for other orgs are ignored. */
  orgId: UUID | null;
  unreadCount: number;
  total: number;
  status: LoadStatus;
  connection: ConnectionStatus;
  /** Most recent push, so open views (e.g. a task's comments) can react to it. */
  lastReceived: AppNotification | null;
}

const initialState: NotificationsState = adapter.getInitialState({
  orgId: null,
  unreadCount: 0,
  total: 0,
  status: "idle",
  connection: "offline",
  lastReceived: null,
});

export const fetchNotifications = apiThunk("notifications/fetch", (orgId: UUID) => notificationsApi.list(orgId));

/** Optimistic; reverts if the server refuses. */
export const setNotificationRead = apiThunk(
  "notifications/setRead",
  ({ orgId, id, read }: { orgId: UUID; id: UUID; read: boolean }) => notificationsApi.setRead(orgId, id, read),
);

export const markAllNotificationsRead = apiThunk("notifications/readAll", (orgId: UUID) => notificationsApi.readAll(orgId));

type ReadState = Extract<RealtimeEvent, { type: "read_state" }>;

const notificationsSlice = createSlice({
  name: "notifications",
  initialState,
  reducers: {
    notificationReceived(state, action: PayloadAction<AppNotification>) {
      const n = action.payload;
      if (n.org_id !== state.orgId) return;
      const isNew = !(n.id in state.entities);
      adapter.upsertOne(state, n);
      if (isNew) {
        state.total += 1;
        if (!n.read_at) state.unreadCount += 1;
      }
      state.lastReceived = n;
    },
    readStateSynced(state, action: PayloadAction<ReadState>) {
      const { org_id, ids, read, unread_count } = action.payload;
      if (org_id !== state.orgId) return;
      const readAt = read ? new Date().toISOString() : null;
      for (const id of ids ?? (state.ids as UUID[])) {
        const n = state.entities[id];
        if (n && Boolean(n.read_at) !== read) n.read_at = readAt;
      }
      state.unreadCount = unread_count; // the server's count is authoritative
    },
    connectionChanged(state, action: PayloadAction<ConnectionStatus>) {
      state.connection = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(orgSwitched, (state) => ({ ...initialState, connection: state.connection }))
      .addCase(fetchNotifications.pending, (state, action) => {
        if (state.orgId !== action.meta.arg) {
          adapter.removeAll(state);
          state.orgId = action.meta.arg;
        }
        state.status = "loading";
      })
      .addCase(fetchNotifications.fulfilled, (state, action) => {
        if (action.meta.arg !== state.orgId) return;
        adapter.setAll(state, action.payload.items);
        state.total = action.payload.total;
        state.unreadCount = action.payload.unread_count;
        state.status = "succeeded";
      })
      .addCase(fetchNotifications.rejected, (state) => {
        state.status = "failed";
      })
      .addCase(setNotificationRead.pending, (state, action) => {
        const { id, read } = action.meta.arg;
        const n = state.entities[id];
        if (!n || Boolean(n.read_at) === read) return;
        n.read_at = read ? new Date().toISOString() : null;
        state.unreadCount = Math.max(0, state.unreadCount + (read ? -1 : 1));
      })
      .addCase(setNotificationRead.rejected, (state, action) => {
        const { id, read } = action.meta.arg;
        const n = state.entities[id];
        if (!n) return;
        n.read_at = read ? null : new Date().toISOString();
        state.unreadCount = Math.max(0, state.unreadCount + (read ? 1 : -1));
      })
      .addCase(markAllNotificationsRead.pending, (state) => {
        const now = new Date().toISOString();
        for (const n of Object.values(state.entities)) if (!n.read_at) n.read_at = now;
        state.unreadCount = 0;
      });
  },
});

export const { notificationReceived, readStateSynced, connectionChanged } = notificationsSlice.actions;
export const notificationSelectors = adapter.getSelectors<{ notifications: NotificationsState }>((s) => s.notifications);
export default notificationsSlice.reducer;
