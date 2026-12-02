# TaskFlow API

FastAPI + async SQLAlchemy + PostgreSQL + JWT.

## Layout

```
app/
  core/       config, security (JWT/hashing), exceptions, FastAPI dependencies
  database/   declarative base + mixins, async engine/session
  models/     SQLAlchemy tables
  schemas/    Pydantic request/response models
  services/   business logic (no FastAPI imports)
  routes/     thin HTTP handlers
  main.py     app factory
migrations/   Alembic
```

Request flow: `routes → services → models`, with `schemas` at the HTTP boundary.

## Run locally

```bash
cp .env.example .env                       # then set JWT_SECRET_KEY (openssl rand -hex 32)
docker compose up -d db                    # Postgres on :5432

python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload
```

Docs: http://localhost:8000/docs

Or run everything in Docker: `docker compose up --build`.

## Migrations

```bash
alembic revision --autogenerate -m "describe change"
alembic upgrade head
```

## Auth flow

1. `POST /api/v1/auth/register` — creates user + first organization (owner).
2. `POST /api/v1/auth/login` — returns `access_token` (15 min) and sets an httpOnly `refresh_token` cookie.
3. Send `Authorization: Bearer <access_token>` on API calls.
4. `POST /api/v1/auth/refresh` — rotates the refresh cookie and returns a new access token.
   Replaying an old refresh token revokes the whole session.
5. `POST /api/v1/auth/logout` — revokes the session and clears the cookie.

## Errors

All errors use RFC 7807 (`application/problem+json`):

```json
{"type": "not_found", "title": "Resource not found", "status": 404,
 "detail": "Task not found", "instance": "/api/v1/orgs/.../tasks/..."}
```

## Tasks

All under `/api/v1/orgs/{org_id}`:

| Method | Path | Purpose |
|---|---|---|
| GET | `/projects/{project_id}/tasks` | List (paginated, filterable) |
| POST | `/projects/{project_id}/tasks` | Create → `201` |
| GET | `/tasks/{task_id}` | Read |
| PATCH | `/tasks/{task_id}` | Partial update (omitted = unchanged, `null` = clear) |
| PUT | `/tasks/{task_id}/assignee` | Assign: `{"assignee_id": "<uuid>" \| null}` |
| PUT | `/tasks/{task_id}/status` | Change status: `{"status": "in_progress"}` |
| DELETE | `/tasks/{task_id}` | Soft-delete the task and its subtasks → `204` |

List query params: `status`, `priority`, `assignee_id`, `parent_task_id`, `due_after`, `due_before`
(inclusive dates), `overdue=true` (past due and not done), `q` (title search),
`sort` (`position`, `due_date`, `-due_date`, `priority`, `-priority`, `created_at`, `-created_at`, `-updated_at`),
`limit`, `offset`.

Access follows the caller's effective project role (org owner/admin → admin; explicit project role;
workspace admin → admin; workspace member/viewer → editor/viewer on workspace-visible projects;
guests only via explicit project roles). Viewers can read, editors/admins can write, and projects
the caller can't see return `404`. Archived projects are read-only. Assignees must have access to the
project. Assigning someone or changing status creates `task_assigned` / `task_status_changed`
notifications for the assignee and reporter, but never for the person who made the change.

## Comments & notifications

Under `/api/v1/orgs/{org_id}`:

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/tasks/{task_id}/comments` | List (oldest first) / add a comment. Editors can write; readers can read. |
| DELETE | `/comments/{comment_id}` | Delete your own comment (project admins: any) |
| GET | `/notifications?unread_only=` | Your notifications here, newest first, with `unread_count` |
| PATCH | `/notifications/{id}` | `{"read": true}` or `{"read": false}` |
| POST | `/notifications/read-all` | Mark everything read |

Events and recipients (the person acting is never notified, and nobody is notified about a
project they can no longer see):

| Event | Type | Notified |
|---|---|---|
| Task assigned (create or change) | `task_assigned` | new assignee |
| Status changed | `task_status_changed` | assignee, reporter |
| Comment added | `task_commented` | assignee, reporter, earlier commenters |

Each notification stores a `data` snapshot (`task_key`, `task_title`, `actor_name`, plus
`old_status`/`new_status` or `comment_excerpt`) so clients render it without extra requests.

### Realtime: `WS /api/v1/ws/notifications`

```
client → {"type":"auth","token":"<access token>"}   first frame, within 10s (not in the URL, so it stays out of logs)
server → {"type":"ready"}                           then refetch the list to catch up
server → {"type":"notification","notification":{…}}
server → {"type":"read_state","org_id","ids"|null,"read","unread_count"}   other tabs/devices stay in sync
server → {"type":"resync"}                          events may have been missed: refetch
server → {"type":"ping"}   client → {"type":"pong"}
client → {"type":"auth","token":"<newer token>"}    optional: extend the session after a refresh
close 4401                                          bad/expired token: refresh it and reconnect
```

**How delivery works:** `NotificationService` writes the row and calls `pg_notify()` in the
**same transaction**, so a push is sent only if the change commits. Every API process holds
one `LISTEN` connection (`app/realtime.py`, visible in `pg_stat_activity` as
`application_name = taskflow-realtime`) and forwards events to its own sockets. That means
it works with multiple workers or containers and needs no Redis. If the listener loses its
connection it reconnects with backoff and tells clients to `resync`.

Limits: NOTIFY payloads are capped at 8 KB, and larger events degrade to a `resync`. Postgres
delivers to whoever is listening at commit time; offline clients catch up from the REST list
when they reconnect.

## Analytics

`GET /api/v1/orgs/{org_id}/analytics?days=7|30|90&tz=<IANA zone>&project_id=<optional>`

One report, aggregated in SQL over **only the projects the caller can see** (same rules as
task access; archived projects and deleted tasks excluded), so totals can't leak work from
private projects. Days are bucketed in `tz`.

| Section | Contents |
|---|---|
| `summary` | total, completed, pending, overdue, completion rate; completed/created in the range and the previous period of the same length; average cycle time (created → done); on-time rate (completed by the due date) |
| `daily` | per day: created, completed, and pending at the end of that day |
| `pending_by_status`, `pending_by_age` | open work by status and by age (0–7, 8–30, 31–90, 90+ days) |
| `team` | per assignee (plus "Unassigned"): completed in range, pending, overdue, avg cycle time, on-time rate |
| `projects` | per project: total, completed, pending, overdue, completion rate |

"Completed" means the task is Done now and `completed_at` (when it last moved to Done) falls
in the range. A reopened task stops counting as completed.

## AI assistant

`POST /api/v1/orgs/{org_id}/ai/task-draft`

```json
{"prompt": "Create a marketing website task for next Friday", "timezone": "Asia/Kolkata", "project_id": null}
```

returns a **draft** for the user to review: nothing is created until the client calls the
normal create-task endpoint.

```json
{"title": "Build marketing website", "description": "…", "priority": "medium",
 "due_date": "2026-12-04", "project_id": "…", "assumptions": ["Read 'next Friday' as Friday, December 4."]}
```

**Setup:** set `ANTHROPIC_API_KEY` in `.env`. Without it the endpoint returns `503`; the rest
of the app is unaffected. `AI_MODEL` (default `claude-opus-5-5`) and `AI_REQUESTS_PER_MINUTE`
(default 10 per user) are optional.

**How it works** (`app/services/ai_service.py`):
- **The call:** one Claude Messages API call through the official `anthropic` SDK. It uses structured output (a
  JSON schema, so the response is always well-formed), `effort: "low"` (a short extraction), and
  server-side `fallbacks: "default"`, which retries a safety-classifier decline on Anthropic's
  recommended model. Anything still declined returns a clear `400`.
- **Dates:** the model never does date arithmetic. The prompt carries today's date in the user's time
  zone and a 60-day calendar with weekday names, and the model copies a date from it. Relative
  dates are explained in `assumptions` so the user can check them.
- **Output is re-validated:** priority must be in the enum; a past or unparseable date is
  dropped, with a note; a project key must be one the user can see, otherwise it's ignored. The
  title is cleaned and lengths are clamped.
- **Privacy:** only the request text, today's date or time zone, and the names of projects the user can see
  are sent. Logs record the request id and token counts, never the prompt.
- **Errors:** an invalid key gives `503`; Anthropic rate limiting gives `429` with `Retry-After`; an outage or
  network failure gives `503`; malformed output gives `502`. The per-user limit counts only requests that reach the model.
  It's in-process, so with N workers the effective limit is N×.

## Testing

```bash
pip install -r requirements-dev.txt
pytest                     # ~15s
pytest tests/test_permissions.py -k ws_viewer   # a slice
```

Tests run against a **real Postgres** database called `<your database>_test` (override with
`TEST_DATABASE_URL`), on the same server as `DATABASE_URL`. Each run drops and recreates it
and builds the schema with the real Alembic migrations, so the migrations are tested too.
Every table is truncated after each test. As a guard, the harness refuses to run unless the
database name contains `test`.

| File | Covers |
|---|---|
| `tests/test_auth.py` | registration and validation, login (with indistinguishable failures), token checks (malformed / forged / expired / wrong type), refresh rotation, replay detection revoking the session, logout, deactivated users |
| `tests/test_projects.py` | create, key rules and uniqueness, cross-org isolation, list/paginate, archive (tasks become read-only), PATCH semantics, delete cascade, who may create or delete |
| `tests/test_tasks.py` | create/numbering/validation, PATCH semantics, `completed_at`, manual ordering, assign/unassign rules, filters/search (literal `%` and `_`)/sort/pagination, subtasks and cycles, subtree delete, notifications |
| `tests/test_permissions.py` | a role × project matrix: owner, org admin, workspace admin/member/viewer, no workspace, project editor/viewer, guests, outsiders × workspace-visible and private projects, across read, create, update, status, comment and delete. Also comment deletion, notification privacy, and analytics visibility |

How the tests are set up:
- **Production settings:** the harness pins the production cookie settings, whatever your `.env` says.
- **Fast hashing:** it swaps in cheap Argon2 parameters, since the real ones cost ~200 ms per hash by design.
- **Known gaps:** two tests in `test_projects.py` are `xfail(strict=True)`. They encode the correct behavior for the
  known project-visibility gap. When the gap is fixed they'll pass, and strict mode then fails the run until
  someone removes the marker.
