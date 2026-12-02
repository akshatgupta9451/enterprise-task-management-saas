import { createEntityAdapter, createSlice, type EntityState } from "@reduxjs/toolkit";

import { projectsApi } from "@/api/endpoints";
import type { Project, ProjectCreate, ProjectUpdate, UUID } from "@/api/types";

import { apiThunk, type LoadStatus } from "./apiThunk";
import { orgSwitched } from "./orgSlice";

const adapter = createEntityAdapter<Project>({
  sortComparer: (a, b) => a.name.localeCompare(b.name),
});

interface ProjectsState extends EntityState<Project, UUID> {
  status: LoadStatus;
  error: string | null;
}

const initialState: ProjectsState = adapter.getInitialState({ status: "idle", error: null });

// Always loads archived projects too; pages filter them client-side.
export const fetchProjects = apiThunk("projects/fetch", (orgId: UUID) =>
  projectsApi.list(orgId, { include_archived: true }),
);

export const createProject = apiThunk("projects/create", ({ orgId, data }: { orgId: UUID; data: ProjectCreate }) =>
  projectsApi.create(orgId, data),
);

export const updateProject = apiThunk(
  "projects/update",
  ({ orgId, projectId, data }: { orgId: UUID; projectId: UUID; data: ProjectUpdate }) =>
    projectsApi.update(orgId, projectId, data),
);

export const deleteProject = apiThunk("projects/delete", ({ orgId, projectId }: { orgId: UUID; projectId: UUID }) =>
  projectsApi.remove(orgId, projectId),
);

const projectsSlice = createSlice({
  name: "projects",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(orgSwitched, () => initialState)
      .addCase(fetchProjects.pending, (state) => {
        state.status = "loading";
        state.error = null;
      })
      .addCase(fetchProjects.fulfilled, (state, action) => {
        adapter.setAll(state, action.payload.items);
        state.status = "succeeded";
      })
      .addCase(fetchProjects.rejected, (state, action) => {
        state.status = "failed";
        state.error = action.payload ?? "Failed to load projects";
      })
      .addCase(createProject.fulfilled, (state, action) => {
        adapter.addOne(state, action.payload);
      })
      .addCase(updateProject.fulfilled, (state, action) => {
        adapter.upsertOne(state, action.payload);
      })
      .addCase(deleteProject.fulfilled, (state, action) => {
        adapter.removeOne(state, action.meta.arg.projectId);
      });
  },
});

export const projectSelectors = adapter.getSelectors<{ projects: ProjectsState }>((s) => s.projects);
export default projectsSlice.reducer;
