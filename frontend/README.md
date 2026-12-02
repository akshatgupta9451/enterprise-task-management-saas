# TaskFlow Web

React 19 + TypeScript + Vite, Tailwind CSS v4, React Router, Redux Toolkit and Axios.

## Run locally

Start the API first (see `../backend/README.md`, it serves on `:8000`), then:

```bash
npm install
npm run dev          # http://localhost:5173
```

Vite proxies `/api` to `http://localhost:8000` (override with `VITE_PROXY_TARGET`), so the app
and API share an origin and no CORS setup is needed.

> **Safari / non-localhost dev hosts:** the refresh cookie is `Secure` by default. Set
> `REFRESH_COOKIE_SECURE=false` in the backend `.env` if sign-in doesn't survive a reload over plain HTTP.

Other scripts: `npm run build` (typecheck + production build), `npm run typecheck`, `npm run preview`,
`npm test` (run once), `npm run test:watch`.

For a deployment where the API lives on another origin, set `VITE_API_URL` (see `.env.example`) and
add the web origin to the backend's `CORS_ORIGINS`. The refresh cookie then needs
`REFRESH_COOKIE_SAMESITE=none` and HTTPS.

## Layout

```
src/
  api/          axios client (auth + refresh interceptors), typed endpoints, API types, error parsing
  store/        Redux Toolkit slices: auth, org, projects, tasks, ui (toasts)
  components/
    charts/     ChartCard (chart/table toggle), StackedBars, LineChart, ColumnChart, Sparkline, tooltip
    dashboard/  data hook + metrics, StatTile, TaskOverview, ActivityFeed
    ui/         Button, form fields, Modal/Drawer, Menu, badges, toaster…
    layout/     AppLayout (collapsible sidebar, org switcher), Navbar (search, Create, account menu), AuthLayout
    tasks/      TaskBoard (drag & drop), TaskList, TaskDrawer, TaskFormModal
    projects/   ProjectFormModal
  pages/        Login, Register, Dashboard, Projects, Tasks, Profile, NotFound
  routes/       RequireAuth / GuestOnly guards
  lib/          formatting, task metadata, helpers
```

## Auth model

- The access token is kept **in memory only** (Redux). The refresh token is the backend's httpOnly cookie.
- On load the app calls `POST /auth/refresh` to restore the session.
- Any `401` triggers one shared refresh and a retry. The backend rotates refresh tokens and revokes
  the session if one is replayed, so concurrent refreshes are de-duplicated.
- Signing out (or a failed refresh) clears every slice.

## Pages

| Route | What it does |
|---|---|
| `/login`, `/register` | Registration creates the user and their organization, then signs in. |
| `/` | Dashboard: date-range (7/14/30 days) and project filters scoping KPI tiles (with deltas and sparklines), a task overview (upcoming / overdue / completed / unassigned), recent activity, project progress, throughput and open work by priority. Every chart has a table view. |
| `/projects` | Project grid with search, workspace filter and archived toggle. Create, edit, archive/restore, delete (owner/admin). |
| `/tasks?project=…` | Kanban board or list view. Search, priority/status filters, "assigned to me", overdue, sort. The task drawer edits details; status and assignee changes apply immediately. Filters live in the URL. |
| `/analytics` | Completed and pending tasks (per day, by status, by age), team productivity per assignee, and project completion %, for 7/30/90 days and optionally one project. Comes from the server-side analytics endpoint and refreshes after task changes. Every chart has a table view. |
| `/profile` | Edit your name, see and switch organizations, sign out. |

## Kanban board

Built on [dnd-kit](https://dndkit.com) (`components/tasks/TaskBoard.tsx`).

- **Input:** mouse (a 6px move starts a drag, so a click still opens the task), touch (press and
  hold ~180ms, so swipes still scroll the board) and keyboard. For the keyboard: Space picks a card
  up, ←/→ move between columns, ↑/↓ move within one, Space drops, Esc cancels, Enter opens the task.
  Screen readers hear each step by task key and column.
- **Saving:** a drop updates the card instantly and sends one `PATCH` with the new `status`, plus
  `position` when sorted by *Manual order*. Positions are floats (the midpoint of the two neighbours),
  so no other card is rewritten. If the request fails the card snaps back and a toast explains why.
  If a card is moved again before the first save returns, only the latest move counts.
- **Other sorts** (due date, priority…): cards can change column but not be reordered by hand. The
  dropped card is placed exactly where the server will sort it, so nothing jumps when the response arrives.
- **Animation:** a lifted, tilted card follows the pointer, a dashed placeholder marks the landing
  spot, neighbours slide out of the way and the drop eases into place. All of this is disabled under
  `prefers-reduced-motion`.
- Each column has inline **Add task** (Enter to add, stays open for the next one).

## Charts

Statuses use one blue ramp (light = To do → dark = Done) everywhere in the app, since they're an
ordered workflow. Chart colors come from a palette validated for color-vision deficiency and
contrast. Charts follow a few conventions: one y-axis, thin marks with 2px gaps, values in
tooltips **and** a table view, and filters in one row above everything they scope.

## Realtime notifications

`api/realtime.ts` keeps one WebSocket open per session (`components/notifications/useRealtimeNotifications.ts`):

- **Reconnecting:** exponential backoff with jitter, and an instant retry when the browser comes back online.
- **Token refresh:** on a `4401` close the client refreshes the access token and reconnects. A token
  refreshed for any other reason is also sent on the open socket, so it doesn't expire mid-session.
- **Catching up:** the list is refetched on every (re)connect, so nothing missed while offline is lost.
- **What a push updates:**
  - the bell badge, the panel and the tab title (`(3) TaskFlow`);
  - a toast, unless that task is already open;
  - the board, live, when the task is in the project on screen;
  - the task's comment thread, if it's open.
- **Bell panel:** All and Unread tabs, a live/reconnecting indicator, per-item read/unread toggles and
  "Mark all as read". Read state syncs across tabs. Clicking an item opens the task (`/tasks?task=…`).

In dev, the Vite proxy forwards the socket too (`ws: true`).

## AI assistant

**Ask AI** (navbar) opens a two-step dialog. First, describe the task in your own words ("Create a
marketing website task for next Friday"), optionally pick a project, and generate. Second, review the
draft: the title, description, priority, deadline (with its weekday) and project are all editable,
and the assistant's assumptions are highlighted for checking. Nothing is created until you click
**Create task**. On a project's task page the assistant drafts into that project by default.

## Testing

Vitest + React Testing Library + MSW (`npm test`, ~4s).

- **`src/test/mockApi.ts`:** an in-memory stand-in for the API, served through MSW. It covers the same paths,
  status codes, `problem+json` errors, roles and read-only users as the real API. Tests arrange state
  directly (`signedInUser()`, `addProject()`, `addTask()`) and assert on what the UI sent
  (`requestsTo("PATCH", "/tasks/…")`). Any request the mock doesn't handle fails the test.
- **`src/test/render.tsx`:** `renderApp(route)` mounts the real routes with a fresh store, and the app restores
  its session through the normal refresh flow. `renderWithStore` is for standalone components.
- **`src/test/setup.ts`:** jest-dom matchers, MSW lifecycle, and stubs for the WebSocket and browser APIs jsdom lacks.

| File | Covers |
|---|---|
| `features/auth.test.tsx` | redirect when signed out, login then return to the requested page, wrong-password message, session restore from the refresh cookie, sign out, registration validation/success/duplicate |
| `api/client.test.ts` | bearer token, refresh-and-retry on 401, **one** shared refresh for concurrent 401s, session expiry, no refresh loop on login or retry |
| `features/projects.test.tsx` | list and archived toggle, search, create with suggested key, key validation and 409, archive, and which controls owners, members and guests see |
| `features/tasks.test.tsx` | board columns, create, status change moves the card, **rollback and message on 403**, assign, PATCH sends only changed fields, delete, search sent to the API and kept in the URL, comments, archived read-only, inaccessible deep links |
| `store/*.test.ts`, `lib/lib.test.ts` | optimistic moves, rollback and out-of-order responses (forced with MSW delays); dropping a stale list response; notification dedupe, org scoping and read sync; the client-side sort mirroring the API's; date helpers |

## Known limitations (API-side)

- There's no invite or member-listing API yet, so an organization only ever has its creator unless
  members are added in the database. Notifications only fire between *different* people, so in
  practice they need that endpoint to be useful.
- There is no endpoint to list organization members, so tasks can only be assigned to **yourself**
  (or unassigned), and other assignees appear as "Another teammate".
- Tasks are listed per project (max 200 per request). The *dashboard* fans out across up to 25 active
  projects; it could switch to the analytics endpoint, which aggregates server-side with no such cap.
- "Recent activity" is reconstructed from task timestamps (created / completed / last updated), so it
  only knows who *created* a task and shows each task's latest update only. An activity-log endpoint
  (the backend already has a `notifications` table) would make it a true audit trail.
- The projects list isn't filtered by project visibility on the server, so private projects you can't
  open still appear. Opening their tasks returns "Project not found".
