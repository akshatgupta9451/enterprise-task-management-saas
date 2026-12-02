import { useEffect, useRef } from "react";
import { useStore } from "react-redux";

import { NotificationSocket } from "@/api/realtime";
import type { RealtimeEvent } from "@/api/types";
import { notificationSentence } from "@/lib/notificationText";
import { sessionExpired } from "@/store/authSlice";
import type { RootState } from "@/store";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { connectionChanged, fetchNotifications, notificationReceived, readStateSynced } from "@/store/notificationsSlice";
import { refreshTask } from "@/store/tasksSlice";
import { toastShown } from "@/store/uiSlice";

/**
 * Keeps one notifications WebSocket open while signed in: pushes land in the store,
 * show a toast, and refresh the affected task if it's on screen. The list is refetched
 * whenever the socket (re)connects, so nothing missed while offline is lost.
 */
export function useRealtimeNotifications() {
  const dispatch = useAppDispatch();
  // The store from context (not the module singleton), so tests can supply their own.
  const store = useStore<RootState>();
  const orgId = useAppSelector((s) => s.org.currentOrgId);
  const token = useAppSelector((s) => s.auth.accessToken);
  const unread = useAppSelector((s) => s.notifications.unreadCount);
  const socketRef = useRef<NotificationSocket | null>(null);
  const orgRef = useRef(orgId);
  orgRef.current = orgId;

  // Load the list for the current org (and again after switching).
  useEffect(() => {
    if (orgId) void dispatch(fetchNotifications(orgId));
  }, [dispatch, orgId]);

  // One socket for the whole session; it carries every org's events.
  useEffect(() => {
    const onEvent = (event: RealtimeEvent) => {
      const currentOrg = orgRef.current;
      switch (event.type) {
        case "ready":
        case "resync":
          if (currentOrg) void dispatch(fetchNotifications(currentOrg));
          return;
        case "notification": {
          const n = event.notification;
          if (n.org_id !== currentOrg) return;
          dispatch(notificationReceived(n));
          // No toast for the task already open in the drawer: the change is visible right there.
          const openTask = new URLSearchParams(window.location.search).get("task");
          if (n.task_id !== openTask) dispatch(toastShown("info", notificationSentence(n)));
          if (n.task_id && n.project_id === store.getState().tasks.projectId) {
            void dispatch(refreshTask({ orgId: currentOrg, taskId: n.task_id }));
          }
          return;
        }
        case "read_state":
          dispatch(readStateSynced(event));
          return;
      }
    };
    const socket = new NotificationSocket({
      getToken: () => store.getState().auth.accessToken,
      onEvent,
      onStatus: (status) => dispatch(connectionChanged(status)),
      onAuthLost: () => dispatch(sessionExpired()),
    });
    socketRef.current = socket;
    socket.start();
    return () => {
      socket.stop();
      socketRef.current = null;
    };
  }, [dispatch, store]);

  // A refreshed access token extends the open socket instead of letting it expire.
  useEffect(() => {
    if (token) socketRef.current?.reauthenticate(token);
  }, [token]);

  // "(3) TaskFlow" in the browser tab.
  useEffect(() => {
    document.title = unread > 0 ? `(${unread > 99 ? "99+" : unread}) TaskFlow` : "TaskFlow";
  }, [unread]);
}
