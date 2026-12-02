import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

import { workspacesApi } from "@/api/endpoints";
import type { Organization, UUID, Workspace } from "@/api/types";

import { apiThunk, type LoadStatus } from "./apiThunk";
import { login, register, restoreSession } from "./authSlice";

const CURRENT_ORG_KEY = "taskflow.currentOrgId";

function readStoredOrgId(): string | null {
  try {
    return localStorage.getItem(CURRENT_ORG_KEY);
  } catch {
    return null;
  }
}

function storeOrgId(id: string): void {
  try {
    localStorage.setItem(CURRENT_ORG_KEY, id);
  } catch {
    // Storage unavailable (private mode); the choice just won't persist.
  }
}

interface OrgState {
  orgs: Organization[];
  currentOrgId: UUID | null;
  workspaces: Workspace[];
  workspacesStatus: LoadStatus;
}

const initialState: OrgState = { orgs: [], currentOrgId: null, workspaces: [], workspacesStatus: "idle" };

export const fetchWorkspaces = apiThunk("org/fetchWorkspaces", (orgId: UUID) => workspacesApi.list(orgId));

const orgSlice = createSlice({
  name: "org",
  initialState,
  reducers: {
    orgSwitched(state, action: PayloadAction<UUID>) {
      if (state.currentOrgId === action.payload) return;
      state.currentOrgId = action.payload;
      state.workspaces = [];
      state.workspacesStatus = "idle";
      storeOrgId(action.payload);
    },
  },
  extraReducers: (builder) => {
    for (const thunk of [restoreSession, login, register]) {
      builder.addCase(thunk.fulfilled, (state, action) => {
        const { orgs } = action.payload;
        state.orgs = orgs;
        const stored = readStoredOrgId();
        state.currentOrgId = orgs.some((o) => o.id === stored) ? stored : (orgs[0]?.id ?? null);
      });
    }
    builder
      .addCase(fetchWorkspaces.pending, (state) => {
        state.workspacesStatus = "loading";
      })
      .addCase(fetchWorkspaces.fulfilled, (state, action) => {
        if (action.meta.arg !== state.currentOrgId) return; // stale response after an org switch
        state.workspaces = action.payload;
        state.workspacesStatus = "succeeded";
      })
      .addCase(fetchWorkspaces.rejected, (state) => {
        state.workspacesStatus = "failed";
      });
  },
});

export const { orgSwitched } = orgSlice.actions;
export default orgSlice.reducer;
