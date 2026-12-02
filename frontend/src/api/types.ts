// Mirrors the FastAPI schemas in backend/app/schemas.

export type UUID = string;
/** ISO calendar date, "YYYY-MM-DD". */
export type ISODate = string;
/** ISO timestamp with timezone. */
export type ISODateTime = string;

export type OrgRole = "owner" | "admin" | "member" | "guest";
export type WorkspaceRole = "admin" | "member" | "viewer";
export type ProjectVisibility = "workspace" | "private";
export type TaskStatus = "todo" | "in_progress" | "in_review" | "done";
export type TaskPriority = "none" | "low" | "medium" | "high" | "urgent";
export type TaskSort =
  | "position"
  | "due_date"
  | "-due_date"
  | "priority"
  | "-priority"
  | "created_at"
  | "-created_at"
  | "-updated_at";

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
}

export interface User {
  id: UUID;
  email: string;
  full_name: string;
  is_email_verified: boolean;
  created_at: ISODateTime;
}

export interface RegisterInput {
  email: string;
  password: string;
  full_name: string;
  organization_name: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface Organization {
  id: UUID;
  name: string;
  slug: string;
  created_at: ISODateTime;
  role: OrgRole;
}

export interface Workspace {
  id: UUID;
  org_id: UUID;
  name: string;
  slug: string;
  description: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  /** null when access comes from an org-wide owner/admin role. */
  role: WorkspaceRole | null;
}

export interface Project {
  id: UUID;
  org_id: UUID;
  workspace_id: UUID;
  key: string;
  name: string;
  description: string | null;
  visibility: ProjectVisibility;
  owner_id: UUID | null;
  archived_at: ISODateTime | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface ProjectCreate {
  workspace_id: UUID;
  key: string;
  name: string;
  description?: string | null;
  visibility: ProjectVisibility;
}

export interface ProjectUpdate {
  name?: string;
  description?: string | null;
  visibility?: ProjectVisibility;
  archived?: boolean;
}

export interface Task {
  id: UUID;
  org_id: UUID;
  project_id: UUID;
  parent_task_id: UUID | null;
  number: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: UUID | null;
  reporter_id: UUID | null;
  due_date: ISODate | null;
  completed_at: ISODateTime | null;
  position: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface TaskCreate {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: UUID | null;
  parent_task_id?: UUID | null;
  due_date?: ISODate | null;
}

/** PATCH semantics: omitted fields are unchanged, null clears a nullable field. */
export type TaskUpdate = Partial<
  Pick<Task, "title" | "description" | "status" | "priority" | "assignee_id" | "parent_task_id" | "due_date" | "position">
>;

export interface TaskQuery {
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: UUID;
  parent_task_id?: UUID;
  due_after?: ISODate;
  due_before?: ISODate;
  overdue?: boolean;
  q?: string;
  sort?: TaskSort;
  limit?: number;
  offset?: number;
}

/** RFC 7807 error body returned by every backend error. */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance?: string;
  errors?: { loc: (string | number)[]; msg: string; type: string }[];
}

export type NotificationType =
  | "task_assigned"
  | "task_status_changed"
  | "task_due_soon"
  | "task_commented"
  | "mentioned"
  | "project_member_added"
  | "workspace_member_added";

export interface AppNotification {
  id: UUID;
  org_id: UUID;
  type: NotificationType;
  actor_id: UUID | null;
  project_id: UUID | null;
  task_id: UUID | null;
  comment_id: UUID | null;
  /** Snapshot taken when it happened, so it renders without extra requests. */
  data: {
    task_key?: string;
    task_title?: string;
    actor_name?: string | null;
    old_status?: TaskStatus;
    new_status?: TaskStatus;
    comment_excerpt?: string;
  };
  read_at: ISODateTime | null;
  created_at: ISODateTime;
}

export interface NotificationPage extends Page<AppNotification> {
  unread_count: number;
}

export interface Comment {
  id: UUID;
  task_id: UUID;
  parent_comment_id: UUID | null;
  body: string;
  /** null once the author's account is deleted. */
  author: { id: UUID; full_name: string } | null;
  created_at: ISODateTime;
  edited_at: ISODateTime | null;
}

/** Server -> client WebSocket messages (see backend app/routes/realtime.py). */
export type RealtimeEvent =
  | { type: "ready" }
  | { type: "ping" }
  | { type: "pong" }
  | { type: "resync" }
  | { type: "notification"; notification: AppNotification }
  | { type: "read_state"; org_id: UUID; ids: UUID[] | null; read: boolean; unread_count: number };

export interface AnalyticsReport {
  start: ISODate;
  end: ISODate;
  timezone: string;
  summary: {
    total: number;
    completed: number;
    pending: number;
    overdue: number;
    completion_rate: number;
    completed_in_range: number;
    completed_previous: number;
    created_in_range: number;
    created_previous: number;
    avg_cycle_days: number | null;
    on_time_rate: number | null;
  };
  daily: { date: ISODate; created: number; completed: number; pending: number }[];
  pending_by_status: { key: TaskStatus; count: number }[];
  pending_by_age: { key: "0-7" | "8-30" | "31-90" | "90+"; count: number }[];
  team: {
    user_id: UUID | null;
    name: string;
    completed_in_range: number;
    pending: number;
    overdue: number;
    avg_cycle_days: number | null;
    on_time_rate: number | null;
  }[];
  projects: {
    project_id: UUID;
    key: string;
    name: string;
    total: number;
    completed: number;
    pending: number;
    overdue: number;
    completion_rate: number;
    completed_in_range: number;
  }[];
}

/** An AI-suggested task for the user to review; nothing is created until they confirm. */
export interface TaskDraft {
  title: string;
  description: string | null;
  priority: TaskPriority;
  due_date: ISODate | null;
  project_id: UUID | null;
  /** How the request was interpreted, e.g. which date "next Friday" became. */
  assumptions: string[];
}
