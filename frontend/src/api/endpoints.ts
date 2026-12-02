import { api } from "./client";
import type {
  AnalyticsReport,
  TaskDraft,
  Comment,
  LoginInput,
  NotificationPage,
  Organization,
  Page,
  Project,
  ProjectCreate,
  ProjectUpdate,
  RegisterInput,
  Task,
  TaskCreate,
  TaskQuery,
  TaskStatus,
  TaskUpdate,
  TokenResponse,
  User,
  UUID,
  Workspace,
} from "./types";

/** Drop undefined/empty values so they don't become `?status=` in the URL. */
function cleanParams<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== false),
  ) as Partial<T>;
}

export const authApi = {
  login: (body: LoginInput) => api.post<TokenResponse>("/auth/login", body).then((r) => r.data),
  register: (body: RegisterInput) => api.post<User>("/auth/register", body).then((r) => r.data),
  logout: () => api.post<void>("/auth/logout").then(() => undefined),
};

export const usersApi = {
  me: () => api.get<User>("/users/me").then((r) => r.data),
  updateMe: (body: { full_name: string }) => api.patch<User>("/users/me", body).then((r) => r.data),
};

export const orgsApi = {
  list: () => api.get<Organization[]>("/orgs").then((r) => r.data),
};

export const workspacesApi = {
  list: (orgId: UUID) => api.get<Workspace[]>(`/orgs/${orgId}/workspaces`).then((r) => r.data),
};

export const projectsApi = {
  list: (orgId: UUID, params: { include_archived?: boolean; workspace_id?: UUID; limit?: number } = {}) =>
    api
      .get<Page<Project>>(`/orgs/${orgId}/projects`, { params: cleanParams({ limit: 200, ...params }) })
      .then((r) => r.data),
  create: (orgId: UUID, body: ProjectCreate) =>
    api.post<Project>(`/orgs/${orgId}/projects`, body).then((r) => r.data),
  update: (orgId: UUID, projectId: UUID, body: ProjectUpdate) =>
    api.patch<Project>(`/orgs/${orgId}/projects/${projectId}`, body).then((r) => r.data),
  remove: (orgId: UUID, projectId: UUID) =>
    api.delete<void>(`/orgs/${orgId}/projects/${projectId}`).then(() => undefined),
};

export const tasksApi = {
  get: (orgId: UUID, taskId: UUID) => api.get<Task>(`/orgs/${orgId}/tasks/${taskId}`).then((r) => r.data),
  list: (orgId: UUID, projectId: UUID, query: TaskQuery = {}) =>
    api
      .get<Page<Task>>(`/orgs/${orgId}/projects/${projectId}/tasks`, { params: cleanParams(query) })
      .then((r) => r.data),
  create: (orgId: UUID, projectId: UUID, body: TaskCreate) =>
    api.post<Task>(`/orgs/${orgId}/projects/${projectId}/tasks`, body).then((r) => r.data),
  update: (orgId: UUID, taskId: UUID, body: TaskUpdate) =>
    api.patch<Task>(`/orgs/${orgId}/tasks/${taskId}`, body).then((r) => r.data),
  assign: (orgId: UUID, taskId: UUID, assigneeId: UUID | null) =>
    api.put<Task>(`/orgs/${orgId}/tasks/${taskId}/assignee`, { assignee_id: assigneeId }).then((r) => r.data),
  setStatus: (orgId: UUID, taskId: UUID, status: TaskStatus) =>
    api.put<Task>(`/orgs/${orgId}/tasks/${taskId}/status`, { status }).then((r) => r.data),
  remove: (orgId: UUID, taskId: UUID) => api.delete<void>(`/orgs/${orgId}/tasks/${taskId}`).then(() => undefined),
};

export const notificationsApi = {
  list: (orgId: UUID, params: { unread_only?: boolean; limit?: number; offset?: number } = {}) =>
    api
      .get<NotificationPage>(`/orgs/${orgId}/notifications`, { params: cleanParams({ limit: 30, ...params }) })
      .then((r) => r.data),
  setRead: (orgId: UUID, id: UUID, read: boolean) =>
    api.patch(`/orgs/${orgId}/notifications/${id}`, { read }).then((r) => r.data),
  readAll: (orgId: UUID) => api.post<void>(`/orgs/${orgId}/notifications/read-all`).then(() => undefined),
};

export const commentsApi = {
  list: (orgId: UUID, taskId: UUID) =>
    api.get<Page<Comment>>(`/orgs/${orgId}/tasks/${taskId}/comments`, { params: { limit: 200 } }).then((r) => r.data),
  create: (orgId: UUID, taskId: UUID, body: string) =>
    api.post<Comment>(`/orgs/${orgId}/tasks/${taskId}/comments`, { body }).then((r) => r.data),
  remove: (orgId: UUID, commentId: UUID) => api.delete<void>(`/orgs/${orgId}/comments/${commentId}`).then(() => undefined),
};

export const analyticsApi = {
  get: (orgId: UUID, params: { days: 7 | 30 | 90; tz: string; project_id?: UUID }) =>
    api.get<AnalyticsReport>(`/orgs/${orgId}/analytics`, { params: cleanParams(params) }).then((r) => r.data),
};

export const aiApi = {
  draftTask: (orgId: UUID, body: { prompt: string; timezone: string; project_id?: UUID }) =>
    api.post<TaskDraft>(`/orgs/${orgId}/ai/task-draft`, body).then((r) => r.data),
};
