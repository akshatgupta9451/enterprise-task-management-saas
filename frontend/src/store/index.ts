import { combineReducers, configureStore, type UnknownAction } from "@reduxjs/toolkit";

import { connectAuth } from "@/api/client";

import auth, { initialAuthState, logout, sessionExpired, tokenReceived } from "./authSlice";
import notifications from "./notificationsSlice";
import org from "./orgSlice";
import projects from "./projectsSlice";
import tasks from "./tasksSlice";
import ui from "./uiSlice";

const appReducer = combineReducers({ auth, org, projects, tasks, notifications, ui });
type AppState = ReturnType<typeof appReducer>;

/** Signing out (or the session expiring) wipes every slice so no data leaks between accounts. */
function rootReducer(state: AppState | undefined, action: UnknownAction): AppState {
  if (logout.fulfilled.match(action) || sessionExpired.match(action)) {
    return appReducer({ auth: { ...initialAuthState, status: "unauthenticated" } } as AppState, action);
  }
  return appReducer(state, action);
}

/**
 * Build a store and connect the API client's auth bridge to it. The app uses the single
 * `store` below; tests build a fresh one each so nothing leaks between them.
 */
export function setupStore(preloadedState?: Partial<AppState>) {
  const store = configureStore({ reducer: rootReducer, preloadedState: preloadedState as AppState | undefined });
  connectAuth({
    getAccessToken: () => store.getState().auth.accessToken,
    onTokenRefreshed: (token) => store.dispatch(tokenReceived(token)),
    onSessionExpired: () => {
      if (store.getState().auth.status === "authenticated") store.dispatch(sessionExpired());
    },
  });
  return store;
}

export const store = setupStore();

export type AppStore = ReturnType<typeof setupStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];
