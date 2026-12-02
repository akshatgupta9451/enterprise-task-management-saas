import { ChevronRight, FolderKanban, LogOut, Menu as MenuIcon, Plus, Search, Sparkles, UserRound } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router";

import { NotificationBell } from "@/components/notifications/NotificationBell";
import { Button, IconButton } from "@/components/ui/Button";
import { Avatar } from "@/components/ui/Display";
import { Menu, MenuDivider, MenuItem } from "@/components/ui/Menu";
import { cn } from "@/lib/cn";
import { logout } from "@/store/authSlice";
import { selectActiveProjects, selectCurrentOrg, useAppDispatch, useAppSelector } from "@/store/hooks";

const SHORTCUT = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K";

const PAGE_TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/projects": "Projects",
  "/tasks": "Tasks",
  "/analytics": "Analytics",
  "/profile": "Profile",
};

/** Jumps to a project, or searches tasks. Focus with "/" or Cmd/Ctrl+K. */
function GlobalSearch() {
  const navigate = useNavigate();
  const location = useLocation();
  const projects = useAppSelector(selectActiveProjects);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () => (q ? projects.filter((p) => p.name.toLowerCase().includes(q) || p.key.toLowerCase().includes(q)).slice(0, 5) : []),
    [projects, q],
  );

  function go(path: string) {
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
    navigate(path);
  }

  function searchTasks(e?: FormEvent) {
    e?.preventDefault();
    if (!q) return;
    // Keep the current project when already on the tasks page.
    const params = new URLSearchParams(location.pathname === "/tasks" ? location.search : "");
    params.set("q", query.trim());
    params.set("view", "list");
    params.delete("task");
    go(`/tasks?${params}`);
  }

  return (
    <div ref={wrapRef} className="relative w-full max-w-md">
      <form onSubmit={searchTasks} role="search">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => e.key === "Escape" && (setOpen(false), e.currentTarget.blur())}
          placeholder="Search tasks and projects"
          aria-label="Search tasks and projects"
          className="h-9 w-full rounded-lg border-0 bg-slate-100 pr-12 pl-9 text-sm text-slate-900 placeholder:text-slate-500 focus:bg-white focus:ring-2 focus:ring-indigo-600"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border border-slate-300 bg-white px-1.5 text-[10px] font-medium text-slate-500">
          {SHORTCUT}
        </kbd>
      </form>
      {open && q && (
        <div className="animate-scale-in absolute inset-x-0 top-full z-40 mt-1.5 rounded-xl bg-white p-1 shadow-lg ring-1 ring-slate-900/10">
          <MenuItem icon={<Search />} onClick={() => searchTasks()}>
            <span className="min-w-0 truncate">
              Search tasks for “<span className="font-medium">{query.trim()}</span>”
            </span>
          </MenuItem>
          {matches.length > 0 && (
            <>
              <MenuDivider />
              <p className="px-2.5 pt-1 pb-1 text-xs font-medium text-slate-500">Projects</p>
              {matches.map((p) => (
                <MenuItem key={p.id} icon={<FolderKanban />} onClick={() => go(`/tasks?project=${p.id}`)}>
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="font-mono text-xs text-slate-400">{p.key}</span>
                </MenuItem>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const user = useAppSelector((s) => s.auth.user);
  if (!user) return null;

  return (
    <Menu
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label="Account menu"
          className="rounded-full ring-offset-2 transition hover:ring-2 hover:ring-slate-200 focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:outline-none"
        >
          <Avatar name={user.full_name} seed={user.id} />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="px-2.5 py-2">
            <p className="truncate text-sm font-medium text-slate-900">{user.full_name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          <MenuDivider />
          <MenuItem icon={<UserRound />} onClick={() => (close(), navigate("/profile"))}>
            Profile
          </MenuItem>
          <MenuDivider />
          <MenuItem danger icon={<LogOut />} onClick={() => (close(), void dispatch(logout()))}>
            Sign out
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

export function Navbar({ onOpenMobileNav, onCreate, onAskAi }: { onOpenMobileNav: () => void; onCreate: () => void; onAskAi: () => void }) {
  const org = useAppSelector(selectCurrentOrg);
  const { pathname } = useLocation();
  const title = PAGE_TITLES[pathname] ?? "Not found";

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <IconButton label="Open menu" onClick={onOpenMobileNav} className="-ml-2 lg:hidden">
          <MenuIcon className="size-5" />
        </IconButton>
        <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm md:flex">
          <span className="truncate text-slate-500">{org?.name}</span>
          <ChevronRight className="size-4 shrink-0 text-slate-300" />
          <span className="font-medium whitespace-nowrap text-slate-900">{title}</span>
        </nav>
        <span className="font-medium text-slate-900 md:hidden">{title}</span>
        <div className="hidden flex-1 justify-center px-4 sm:flex">
          <GlobalSearch />
        </div>
        <div className={cn("ml-auto flex items-center gap-2 sm:ml-0")}>
          <Button
            variant="secondary"
            size="md"
            icon={<Sparkles className="size-4 text-indigo-600" />}
            onClick={onAskAi}
            aria-label="Create a task with AI"
            title="Create a task with AI"
          >
            <span className="hidden md:inline">Ask AI</span>
          </Button>
          <Button size="md" icon={<Plus className="size-4" />} onClick={onCreate} aria-label="Create task">
            <span className="hidden sm:inline">Create</span>
          </Button>
          <NotificationBell />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
