/**
 * An in-memory stand-in for the TaskFlow API, served through MSW.
 *
 * It mirrors the real API's contracts (paths, status codes, problem+json errors, PATCH
 * semantics, roles) closely enough to drive whole pages, while letting a test arrange
 * state directly (`db`) and inspect what the UI sent (`db.requests`). The real
 * permission rules are tested in the backend suite; here they only need to look real.
 */
import { http, HttpResponse, type JsonBodyType } from "msw";
import { setupServer } from "msw/node";

import type { AppNotification, Comment, OrgRole, Project, Task, TaskStatus, User } from "@/api/types";

const API = "/api/v1";
const ORG_ID = "org-1";
const WORKSPACE_ID = "ws-1";
export const PASSWORD = "correct-horse-battery";

interface MockUser extends User {
  password: string;
  role: OrgRole;
  /** Projects where this user may read but not write (simulates a project viewer). */
  readOnlyProjects: string[];
}

interface Db {
  users: MockUser[];
  projects: Project[];
  tasks: Task[];
  comments: Comment[];
  notifications: AppNotification[];
  /** User whose refresh cookie the "browser" holds, if any. */
  session: string | null;
  tokens: Map<string, string>; // access token -> user id
  requests: { method: string; path: string; body: unknown; search: string }[];
  seq: number;
}

export const db: Db = {} as Db;

const now = () => new Date().toISOString();

export function resetMockDb(): void {
  Object.assign(db, {
    users: [],
    projects: [],
    tasks: [],
    comments: [],
    notifications: [],
    session: null,
    tokens: new Map(),
    requests: [],
    seq: 0,
  });
}
resetMockDb();

const nextId = (prefix: string) => `${prefix}-${++db.seq}`;

// ── Arrange helpers for tests ─────────────────────────────────────────────────

export function addUser(overrides: Partial<MockUser> = {}): MockUser {
  const id = overrides.id ?? nextId("user");
  const user: MockUser = {
    id,
    email: `${id}@example.com`,
    full_name: "Olivia Owner",
    is_email_verified: true,
    created_at: now(),
    password: PASSWORD,
    role: "owner",
    readOnlyProjects: [],
    ...overrides,
  };
  db.users.push(user);
  return user;
}

/** A user whose refresh cookie is still valid, so the app restores their session on load. */
export function signedInUser(overrides: Partial<MockUser> = {}): MockUser {
  const user = addUser(overrides);
  db.session = user.id;
  return user;
}

export function addProject(overrides: Partial<Project> = {}): Project {
  const project: Project = {
    id: nextId("project"),
    org_id: ORG_ID,
    workspace_id: WORKSPACE_ID,
    key: "WEB",
    name: "Website Redesign",
    description: null,
    visibility: "workspace",
    owner_id: null,
    archived_at: null,
    created_at: now(),
    updated_at: now(),
    ...overrides,
  };
  db.projects.push(project);
  return project;
}

export function addTask(project: Project, overrides: Partial<Task> = {}): Task {
  const number = db.tasks.filter((t) => t.project_id === project.id).length + 1;
  const task: Task = {
    id: nextId("task"),
    org_id: ORG_ID,
    project_id: project.id,
    parent_task_id: null,
    number,
    title: `Task ${number}`,
    description: null,
    status: "todo",
    priority: "none",
    assignee_id: null,
    reporter_id: null,
    due_date: null,
    completed_at: null,
    position: number,
    created_at: now(),
    updated_at: now(),
    ...overrides,
  };
  db.tasks.push(task);
  return task;
}

export const requestsTo = (method: string, pathFragment: string) =>
  db.requests.filter((r) => r.method === method && r.path.includes(pathFragment));

// ── HTTP plumbing ─────────────────────────────────────────────────────────────

function problem(status: number, detail: string, extra: Record<string, unknown> = {}) {
  const titles: Record<number, string> = { 400: "Bad Request", 401: "Authentication required", 403: "Permission denied", 404: "Resource not found", 409: "Conflict", 422: "Validation failed" };
  return HttpResponse.json(
    { type: "error", title: titles[status] ?? "Error", status, detail, ...extra },
    { status, headers: { "content-type": "application/problem+json" } },
  );
}

function currentUser(request: Request): MockUser | null {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  const id = token ? db.tokens.get(token) : undefined;
  return db.users.find((u) => u.id === id) ?? null;
}

function issueToken(user: MockUser) {
  const token = `token-${user.id}-${++db.seq}`;
  db.tokens.set(token, user.id);
  return { access_token: token, token_type: "bearer", expires_in: 900 };
}

const page = <T,>(items: T[], url: URL, total = items.length) => {
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  return { items: items.slice(offset, offset + limit), total, limit, offset };
};

type Handler = (args: { request: Request; params: Record<string, string>; url: URL; user: MockUser; body: any }) => Response | JsonBodyType | Promise<Response | JsonBodyType>;

/** Authenticated route: records the request, enforces the bearer token, parses JSON. */
function authed(method: "get" | "post" | "patch" | "put" | "delete", path: string, handler: Handler) {
  return http[method](`${API}${path}`, async ({ request, params }) => {
    const url = new URL(request.url);
    const body = ["post", "patch", "put"].includes(method) ? await request.clone().json().catch(() => null) : null;
    db.requests.push({ method: method.toUpperCase(), path: url.pathname, body, search: url.search });
    const user = currentUser(request);
    if (!user) return problem(401, "Missing or invalid bearer token");
    const result = await handler({ request, params: params as Record<string, string>, url, user, body });
    return result instanceof Response ? result : HttpResponse.json(result);
  });
}

function recordPublic(request: Request, body: unknown) {
  const url = new URL(request.url);
  db.requests.push({ method: request.method, path: url.pathname, body, search: url.search });
}

const canWrite = (user: MockUser, projectId: string) => user.role !== "guest" && !user.readOnlyProjects.includes(projectId);

function writableTask(user: MockUser, taskId: string): Task | Response {
  const task = db.tasks.find((t) => t.id === taskId);
  if (!task) return problem(404, "Task not found");
  const project = db.projects.find((p) => p.id === task.project_id)!;
  if (project.archived_at) return problem(400, "Tasks in an archived project cannot be changed");
  if (!canWrite(user, project.id)) return problem(403, "You have read-only access to this project");
  return task;
}

function applyTaskChanges(task: Task, changes: Partial<Task>) {
  if (changes.status && changes.status !== task.status) {
    task.completed_at = changes.status === "done" ? now() : null;
  }
  Object.assign(task, changes, { updated_at: now() });
  return task;
}

// ── Routes ────────────────────────────────────────────────────────────────────

export const handlers = [
  // Auth
  http.post(`${API}/auth/login`, async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string };
    recordPublic(request, body);
    const user = db.users.find((u) => u.email === body.email.toLowerCase());
    if (!user || user.password !== body.password) return problem(401, "Invalid email or password");
    db.session = user.id;
    return HttpResponse.json(issueToken(user));
  }),
  http.post(`${API}/auth/register`, async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string; full_name: string };
    recordPublic(request, body);
    if (db.users.some((u) => u.email === body.email.toLowerCase())) return problem(409, "An account with this email already exists");
    const user = addUser({ email: body.email.toLowerCase(), full_name: body.full_name, password: body.password });
    const { password: _pw, role: _r, readOnlyProjects: _p, ...publicUser } = user;
    return HttpResponse.json(publicUser, { status: 201 });
  }),
  http.post(`${API}/auth/refresh`, ({ request }) => {
    recordPublic(request, null);
    const user = db.users.find((u) => u.id === db.session);
    return user ? HttpResponse.json(issueToken(user)) : problem(401, "Missing refresh token");
  }),
  http.post(`${API}/auth/logout`, ({ request }) => {
    recordPublic(request, null);
    db.session = null;
    return new HttpResponse(null, { status: 204 });
  }),

  // User & org
  authed("get", "/users/me", ({ user }) => {
    const { password: _pw, role: _r, readOnlyProjects: _p, ...me } = user;
    return me;
  }),
  authed("patch", "/users/me", ({ user, body }) => {
    user.full_name = body.full_name;
    const { password: _pw, role: _r, readOnlyProjects: _p, ...me } = user;
    return me;
  }),
  authed("get", "/orgs", ({ user }) => [{ id: ORG_ID, name: "Acme", slug: "acme", created_at: now(), role: user.role }]),
  authed("get", "/orgs/:org/workspaces", () => [
    { id: WORKSPACE_ID, org_id: ORG_ID, name: "General", slug: "general", description: null, created_at: now(), updated_at: now(), role: "admin" },
  ]),
  authed("get", "/orgs/:org/notifications", ({ url }) => ({ ...page(db.notifications, url), unread_count: db.notifications.filter((n) => !n.read_at).length })),

  // Projects
  authed("get", "/orgs/:org/projects", ({ url }) => {
    const includeArchived = url.searchParams.get("include_archived") === "true";
    const items = db.projects.filter((p) => includeArchived || !p.archived_at).sort((a, b) => a.name.localeCompare(b.name));
    return page(items, url);
  }),
  authed("post", "/orgs/:org/projects", ({ user, body }) => {
    if (user.role === "guest") return problem(403, "Your role does not allow this action");
    if (db.projects.some((p) => p.key === body.key)) return problem(409, `A project with key '${body.key}' already exists`);
    return HttpResponse.json(addProject({ ...body, owner_id: user.id }), { status: 201 });
  }),
  authed("patch", "/orgs/:org/projects/:id", ({ params, body }) => {
    const project = db.projects.find((p) => p.id === params.id);
    if (!project) return problem(404, "Project not found");
    const { archived, ...rest } = body;
    if (archived !== undefined) project.archived_at = archived ? now() : null;
    return Object.assign(project, rest, { updated_at: now() });
  }),
  authed("delete", "/orgs/:org/projects/:id", ({ user, params }) => {
    if (!["owner", "admin"].includes(user.role)) return problem(403, "Your role does not allow this action");
    db.projects = db.projects.filter((p) => p.id !== params.id);
    return new HttpResponse(null, { status: 204 });
  }),

  // Tasks
  authed("get", "/orgs/:org/projects/:id/tasks", ({ params, url }) => {
    const q = url.searchParams.get("q")?.toLowerCase();
    const status = url.searchParams.get("status") as TaskStatus | null;
    const assignee = url.searchParams.get("assignee_id");
    const items = db.tasks
      .filter((t) => t.project_id === params.id)
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .filter((t) => !status || t.status === status)
      .filter((t) => !assignee || t.assignee_id === assignee)
      .sort((a, b) => a.position - b.position);
    return page(items, url);
  }),
  authed("post", "/orgs/:org/projects/:id/tasks", ({ user, params, body }) => {
    const project = db.projects.find((p) => p.id === params.id);
    if (!project) return problem(404, "Project not found");
    if (project.archived_at) return problem(400, "Tasks in an archived project cannot be changed");
    if (!canWrite(user, project.id)) return problem(403, "You have read-only access to this project");
    const task = addTask(project, { ...body, reporter_id: user.id, completed_at: body.status === "done" ? now() : null });
    return HttpResponse.json(task, { status: 201 });
  }),
  authed("get", "/orgs/:org/tasks/:id", ({ params }) => db.tasks.find((t) => t.id === params.id) ?? problem(404, "Task not found")),
  authed("patch", "/orgs/:org/tasks/:id", ({ user, params, body }) => {
    const task = writableTask(user, params.id);
    return task instanceof Response ? task : applyTaskChanges(task, body);
  }),
  authed("put", "/orgs/:org/tasks/:id/status", ({ user, params, body }) => {
    const task = writableTask(user, params.id);
    return task instanceof Response ? task : applyTaskChanges(task, { status: body.status });
  }),
  authed("put", "/orgs/:org/tasks/:id/assignee", ({ user, params, body }) => {
    const task = writableTask(user, params.id);
    return task instanceof Response ? task : applyTaskChanges(task, { assignee_id: body.assignee_id });
  }),
  authed("delete", "/orgs/:org/tasks/:id", ({ user, params }) => {
    const task = writableTask(user, params.id);
    if (task instanceof Response) return task;
    db.tasks = db.tasks.filter((t) => t.id !== task.id);
    return new HttpResponse(null, { status: 204 });
  }),

  // Comments
  authed("get", "/orgs/:org/tasks/:id/comments", ({ params, url }) => page(db.comments.filter((c) => c.task_id === params.id), url)),
  authed("post", "/orgs/:org/tasks/:id/comments", ({ user, params, body }) => {
    const comment: Comment = { id: nextId("comment"), task_id: params.id, parent_comment_id: null, body: body.body, author: { id: user.id, full_name: user.full_name }, created_at: now(), edited_at: null };
    db.comments.push(comment);
    return HttpResponse.json(comment, { status: 201 });
  }),
];

export const server = setupServer(...handlers);
