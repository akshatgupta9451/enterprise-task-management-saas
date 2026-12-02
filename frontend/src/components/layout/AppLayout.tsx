import {
  BarChart3,
  Building2,
  Check,
  ChevronsUpDown,
  FolderKanban,
  LayoutDashboard,
  ListTodo,
  PanelLeftClose,
  PanelLeftOpen,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router";

import { AiTaskModal } from "@/components/ai/AiTaskModal";
import { useRealtimeNotifications } from "@/components/notifications/useRealtimeNotifications";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { IconButton } from "@/components/ui/Button";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { cn } from "@/lib/cn";
import { ORG_ROLE_LABEL } from "@/lib/taskMeta";
import { ProjectMark } from "@/pages/ProjectsPage";
import { selectActiveProjects, selectCurrentOrg, useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchWorkspaces, orgSwitched } from "@/store/orgSlice";
import { fetchProjects } from "@/store/projectsSlice";

import { Logo } from "./Logo";
import { Navbar } from "./Navbar";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/projects", label: "Projects", icon: FolderKanban, end: false },
  { to: "/tasks", label: "Tasks", icon: ListTodo, end: false },
  { to: "/analytics", label: "Analytics", icon: BarChart3, end: false },
  { to: "/profile", label: "Profile", icon: UserRound, end: false },
];

const COLLAPSED_KEY = "taskflow.sidebarCollapsed";
const SIDEBAR_PROJECTS = 6;

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function OrgSwitcher({ compact }: { compact: boolean }) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const orgs = useAppSelector((s) => s.org.orgs);
  const current = useAppSelector(selectCurrentOrg);
  if (!current) return null;

  return (
    <Menu
      align="left"
      className="w-full"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          title={compact ? current.name : undefined}
          className={cn("flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-slate-100", compact && "justify-center")}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-sm font-semibold text-white">
            {current.name.charAt(0).toUpperCase()}
          </span>
          {!compact && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-900">{current.name}</span>
                <span className="block text-xs text-slate-500">{ORG_ROLE_LABEL[current.role]}</span>
              </span>
              <ChevronsUpDown className="size-4 shrink-0 text-slate-400" />
            </>
          )}
        </button>
      )}
    >
      {(close) => (
        <>
          <p className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-slate-500">Organizations</p>
          {orgs.map((org) => (
            <MenuItem
              key={org.id}
              icon={<Building2 />}
              onClick={() => {
                close();
                if (org.id !== current.id) {
                  dispatch(orgSwitched(org.id));
                  navigate("/");
                }
              }}
            >
              <span className="flex-1 truncate">{org.name}</span>
              {org.id === current.id && <Check className="size-4 text-indigo-600" />}
            </MenuItem>
          ))}
        </>
      )}
    </Menu>
  );
}

function SidebarContent({ compact, onNavigate }: { compact: boolean; onNavigate?: () => void }) {
  const projects = useAppSelector(selectActiveProjects);
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const activeProjectId = pathname === "/tasks" ? params.get("project") : null;

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3">
      <div className={cn("flex h-8 items-center px-2", compact && "justify-center px-0")}>
        <Link to="/" onClick={onNavigate} aria-label="TaskFlow home">
          <Logo compact={compact} />
        </Link>
      </div>
      <OrgSwitcher compact={compact} />
      <nav className="flex flex-col gap-0.5" aria-label="Main">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            title={compact ? label : undefined}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                compact && "justify-center px-0",
                isActive ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
              )
            }
          >
            <Icon className="size-[18px] shrink-0" />
            {!compact && label}
          </NavLink>
        ))}
      </nav>

      {!compact && projects.length > 0 && (
        <div>
          <div className="flex items-center justify-between px-2.5 pb-1.5">
            <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Your projects</p>
            <Link to="/projects" onClick={onNavigate} className="text-xs font-medium text-slate-400 hover:text-slate-700">
              All
            </Link>
          </div>
          <ul className="flex flex-col gap-0.5">
            {projects.slice(0, SIDEBAR_PROJECTS).map((p) => (
              <li key={p.id}>
                <Link
                  to={`/tasks?project=${p.id}`}
                  onClick={onNavigate}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors",
                    activeProjectId === p.id ? "bg-slate-100 font-medium text-slate-900" : "text-slate-600 hover:bg-slate-100",
                  )}
                >
                  <ProjectMark project={p} size="sm" />
                  <span className="truncate">{p.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function AppLayout() {
  const dispatch = useAppDispatch();
  const orgId = useAppSelector((s) => s.org.currentOrgId);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [creating, setCreating] = useState(false);
  const [askingAi, setAskingAi] = useState(false);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  // On a project's task page, the assistant drafts into that project by default.
  const currentProjectId = location.pathname === "/tasks" ? (searchParams.get("project") ?? undefined) : undefined;
  useRealtimeNotifications();

  // Projects and workspaces are needed on most pages; (re)load them per organization.
  useEffect(() => {
    if (!orgId) return;
    void dispatch(fetchProjects(orgId));
    void dispatch(fetchWorkspaces(orgId));
  }, [dispatch, orgId]);

  useEffect(() => setMobileOpen(false), [location.pathname]);

  function toggleCollapsed() {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      } catch {
        // Preference just won't persist.
      }
      return !c;
    });
  }

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex",
          collapsed ? "w-[68px]" : "w-64",
        )}
      >
        <div className="min-h-0 flex-1">
          <SidebarContent compact={collapsed} />
        </div>
        <div className={cn("border-t border-slate-200 p-3", collapsed && "flex justify-center")}>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
            {!collapsed && "Collapse"}
          </button>
        </div>
      </aside>

      {/* Mobile sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative h-full w-72 max-w-[85vw] bg-white shadow-xl">
            <IconButton label="Close menu" className="absolute top-3 right-3 z-10" onClick={() => setMobileOpen(false)}>
              <X className="size-5" />
            </IconButton>
            <SidebarContent compact={false} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className={cn("transition-[padding] duration-200", collapsed ? "lg:pl-[68px]" : "lg:pl-64")}>
        <Navbar onOpenMobileNav={() => setMobileOpen(true)} onCreate={() => setCreating(true)} onAskAi={() => setAskingAi(true)} />
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>

      <TaskFormModal open={creating} onClose={() => setCreating(false)} />
      <AiTaskModal open={askingAi} onClose={() => setAskingAi(false)} defaultProjectId={currentProjectId} />
    </div>
  );
}
