import { Archive, ArchiveRestore, FolderKanban, Globe2, Lock, MoreHorizontal, Plus, Search, Settings2, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";

import type { Project } from "@/api/types";
import { ProjectFormModal } from "@/components/projects/ProjectFormModal";
import { Button, IconButton } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Badge, Card, EmptyState, ErrorBanner, PageHeader } from "@/components/ui/Display";
import { Checkbox, FilterSelect } from "@/components/ui/Field";
import { Menu, MenuDivider, MenuItem } from "@/components/ui/Menu";
import { Skeleton } from "@/components/ui/Spinner";
import { cn } from "@/lib/cn";
import { formatDate, pluralize } from "@/lib/format";
import { selectCurrentOrg, useAppDispatch, useAppSelector, useOrgId, useToast } from "@/store/hooks";
import { deleteProject, fetchProjects, projectSelectors, updateProject } from "@/store/projectsSlice";

const KEY_COLORS = [
  "bg-indigo-600",
  "bg-emerald-600",
  "bg-amber-500",
  "bg-rose-600",
  "bg-sky-600",
  "bg-violet-600",
  "bg-teal-600",
];

export function projectColor(project: Project): string {
  let hash = 0;
  for (const ch of project.key) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return KEY_COLORS[Math.abs(hash) % KEY_COLORS.length];
}

export function ProjectMark({ project, size = "md" }: { project: Project; size?: "sm" | "md" }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg font-semibold text-white",
        size === "md" ? "size-10 text-xs" : "size-7 text-[10px]",
        projectColor(project),
      )}
    >
      {project.key.slice(0, 3)}
    </span>
  );
}

function ProjectCard({
  project,
  workspaceName,
  canEdit,
  canDelete,
  onEdit,
  onArchiveToggle,
  onDelete,
}: {
  project: Project;
  workspaceName: string | undefined;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onArchiveToggle: () => void;
  onDelete: () => void;
}) {
  const archived = project.archived_at !== null;
  return (
    <Card className={cn("group relative flex flex-col p-5 transition hover:border-slate-300 hover:shadow-md", archived && "opacity-75")}>
      <div className="flex items-start justify-between gap-3">
        <ProjectMark project={project} />
        {canEdit && (
          <Menu
            trigger={({ toggle, open }) => (
              <IconButton label="Project actions" onClick={toggle} aria-expanded={open} className="relative z-10 -mt-1 -mr-2">
                <MoreHorizontal className="size-5" />
              </IconButton>
            )}
          >
            {(close) => (
              <>
                <MenuItem icon={<Settings2 />} onClick={() => (close(), onEdit())}>
                  Settings
                </MenuItem>
                <MenuItem icon={archived ? <ArchiveRestore /> : <Archive />} onClick={() => (close(), onArchiveToggle())}>
                  {archived ? "Restore" : "Archive"}
                </MenuItem>
                {canDelete && (
                  <>
                    <MenuDivider />
                    <MenuItem danger icon={<Trash2 />} onClick={() => (close(), onDelete())}>
                      Delete
                    </MenuItem>
                  </>
                )}
              </>
            )}
          </Menu>
        )}
      </div>
      <h3 className="mt-4 font-semibold text-slate-900">
        {/* Stretched link: the whole card opens the project's tasks. */}
        <Link to={`/tasks?project=${project.id}`} className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none">
          {project.name}
        </Link>
      </h3>
      <p className="mt-1 line-clamp-2 min-h-10 text-sm text-slate-500">{project.description || "No description"}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
        <Badge className="bg-slate-100 font-mono text-slate-600">{project.key}</Badge>
        {project.visibility === "private" ? (
          <span className="inline-flex items-center gap-1">
            <Lock className="size-3.5" /> Private
          </span>
        ) : (
          <span className="inline-flex items-center gap-1">
            <Globe2 className="size-3.5" /> {workspaceName ?? "Workspace"}
          </span>
        )}
        {archived ? (
          <Badge className="ml-auto bg-amber-50 text-amber-700">Archived</Badge>
        ) : (
          <span className="ml-auto">Created {formatDate(project.created_at)}</span>
        )}
      </div>
    </Card>
  );
}

export function ProjectsPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const orgId = useOrgId();
  const toast = useToast();
  const org = useAppSelector(selectCurrentOrg);
  const projects = useAppSelector(projectSelectors.selectAll);
  const { status, error } = useAppSelector((s) => s.projects);
  const workspaces = useAppSelector((s) => s.org.workspaces);

  const [search, setSearch] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [modal, setModal] = useState<{ project?: Project } | null>(null);
  const [toDelete, setToDelete] = useState<Project | null>(null);

  const canEdit = org?.role !== "guest";
  const canDelete = org?.role === "owner" || org?.role === "admin";
  const workspaceNames = useMemo(() => new Map(workspaces.map((w) => [w.id, w.name])), [workspaces]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter(
      (p) =>
        (showArchived || !p.archived_at) &&
        (!workspaceId || p.workspace_id === workspaceId) &&
        (!q || p.name.toLowerCase().includes(q) || p.key.toLowerCase().includes(q)),
    );
  }, [projects, search, workspaceId, showArchived]);

  const activeCount = projects.filter((p) => !p.archived_at).length;
  const filtering = search !== "" || workspaceId !== "";

  async function toggleArchive(project: Project) {
    const archived = project.archived_at === null;
    try {
      await dispatch(updateProject({ orgId, projectId: project.id, data: { archived } })).unwrap();
      toast("success", archived ? `Archived ${project.name}` : `Restored ${project.name}`);
    } catch (err) {
      toast("error", String(err));
    }
  }

  return (
    <>
      <PageHeader
        title="Projects"
        description={status === "succeeded" ? `${pluralize(activeCount, "active project")} in ${org?.name}` : undefined}
        actions={
          canEdit && (
            <Button icon={<Plus className="size-4" />} onClick={() => setModal({})}>
              New project
            </Button>
          )
        }
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects"
            aria-label="Search projects"
            className="h-9 w-full rounded-lg border-0 bg-white pr-3 pl-9 text-sm shadow-sm ring-1 ring-slate-300 ring-inset placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-600"
          />
        </div>
        {workspaces.length > 1 && (
          <FilterSelect value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} aria-label="Workspace" className="sm:w-48">
            <option value="">All workspaces</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </FilterSelect>
        )}
        <Checkbox label="Show archived" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
      </div>

      {status === "failed" && error && <ErrorBanner message={error} onRetry={() => dispatch(fetchProjects(orgId))} />}

      {status === "loading" && projects.length === 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-48 rounded-xl" />
          ))}
        </div>
      ) : visible.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              workspaceName={workspaceNames.get(project.workspace_id)}
              canEdit={canEdit}
              canDelete={canDelete}
              onEdit={() => setModal({ project })}
              onArchiveToggle={() => toggleArchive(project)}
              onDelete={() => setToDelete(project)}
            />
          ))}
        </div>
      ) : status === "succeeded" ? (
        <Card>
          {filtering ? (
            <EmptyState
              icon={<Search className="size-6" />}
              title="No matching projects"
              description="Try a different search or workspace."
              action={
                <Button variant="secondary" onClick={() => (setSearch(""), setWorkspaceId(""))}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<FolderKanban className="size-6" />}
              title="No projects yet"
              description="Create your first project to start organizing tasks."
              action={
                canEdit && (
                  <Button icon={<Plus className="size-4" />} onClick={() => setModal({})}>
                    New project
                  </Button>
                )
              }
            />
          )}
        </Card>
      ) : null}

      <ProjectFormModal
        open={modal !== null}
        project={modal?.project}
        onClose={() => setModal(null)}
        onCreated={(p) => navigate(`/tasks?project=${p.id}`)}
      />
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title="Delete project?"
        message={`"${toDelete?.name}" and all of its tasks will be permanently deleted. This can't be undone. Consider archiving instead.`}
        confirmLabel="Delete project"
        onConfirm={async () => {
          if (!toDelete) return;
          try {
            await dispatch(deleteProject({ orgId, projectId: toDelete.id })).unwrap();
            toast("success", `Deleted ${toDelete.name}`);
          } catch (err) {
            toast("error", String(err));
            throw err;
          }
        }}
      />
    </>
  );
}
