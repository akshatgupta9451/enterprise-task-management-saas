import { Globe2, Lock } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import type { Project, ProjectVisibility } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/Display";
import { Input, Select, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Overlay";
import { cn } from "@/lib/cn";
import { useAppDispatch, useAppSelector, useOrgId, useToast } from "@/store/hooks";
import { createProject, updateProject } from "@/store/projectsSlice";

const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,9}$/;

/** "Mobile App Redesign" -> "MAR"; "Marketing" -> "MAR". */
function suggestKey(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, "").split(/\s+/).filter(Boolean);
  const key = words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 3);
  return key.replace(/^[0-9]+/, "").slice(0, 10);
}

const VISIBILITY_OPTIONS: { value: ProjectVisibility; label: string; text: string; icon: typeof Globe2 }[] = [
  { value: "workspace", label: "Workspace", text: "Everyone in the workspace can see it", icon: Globe2 },
  { value: "private", label: "Private", text: "Only project members and admins", icon: Lock },
];

interface ProjectFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Edit this project; create a new one when omitted. */
  project?: Project;
  onCreated?: (project: Project) => void;
}

export function ProjectFormModal({ open, onClose, project, onCreated }: ProjectFormModalProps) {
  const dispatch = useAppDispatch();
  const orgId = useOrgId();
  const toast = useToast();
  const workspaces = useAppSelector((s) => s.org.workspaces);
  const editing = project !== undefined;

  const [form, setForm] = useState({ workspace_id: "", name: "", key: "", description: "", visibility: "workspace" as ProjectVisibility });
  const [keyTouched, setKeyTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setKeyTouched(editing);
    setForm(
      project
        ? { workspace_id: project.workspace_id, name: project.name, key: project.key, description: project.description ?? "", visibility: project.visibility }
        : { workspace_id: workspaces[0]?.id ?? "", name: "", key: "", description: "", visibility: "workspace" },
    );
    // Only reset when the modal opens or the target changes.
  }, [open, project?.id]);

  // Fill in a workspace once they finish loading.
  useEffect(() => {
    if (open && !form.workspace_id && workspaces[0]) setForm((f) => ({ ...f, workspace_id: workspaces[0].id }));
  }, [open, workspaces, form.workspace_id]);

  const keyError = form.key && !KEY_PATTERN.test(form.key) ? "2–10 characters: a letter, then letters or digits" : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (keyError) return;
    setSaving(true);
    setError(null);
    try {
      if (project) {
        await dispatch(
          updateProject({
            orgId,
            projectId: project.id,
            data: { name: form.name.trim(), description: form.description.trim() || null, visibility: form.visibility },
          }),
        ).unwrap();
        toast("success", "Project updated");
      } else {
        const created = await dispatch(
          createProject({
            orgId,
            data: {
              workspace_id: form.workspace_id,
              name: form.name.trim(),
              key: form.key,
              description: form.description.trim() || null,
              visibility: form.visibility,
            },
          }),
        ).unwrap();
        toast("success", `Created ${created.name}`);
        onCreated?.(created);
      }
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? "Project settings" : "New project"}
      description={editing ? undefined : "Projects group related tasks under a short key, like ENG-42."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="project-form" loading={saving} disabled={!editing && workspaces.length === 0}>
            {editing ? "Save changes" : "Create project"}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={submit} className="space-y-4">
        {error && <ErrorBanner message={error} />}
        {!editing && (
          <Select
            label="Workspace"
            required
            value={form.workspace_id}
            onChange={(e) => setForm({ ...form, workspace_id: e.target.value })}
            hint={workspaces.length === 0 ? "You don't belong to any workspace yet." : undefined}
          >
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
        )}
        <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
          <Input
            label="Name"
            required
            autoFocus
            maxLength={200}
            value={form.name}
            onChange={(e) => {
              const name = e.target.value;
              setForm((f) => ({ ...f, name, key: keyTouched ? f.key : suggestKey(name) }));
            }}
            placeholder="e.g. Website Redesign"
          />
          <Input
            label="Key"
            required
            disabled={editing}
            maxLength={10}
            value={form.key}
            onChange={(e) => {
              setKeyTouched(true);
              setForm({ ...form, key: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") });
            }}
            error={keyError}
            hint={editing ? "Keys can't change" : undefined}
            className="font-mono uppercase"
            placeholder="WEB"
          />
        </div>
        <Textarea
          label="Description"
          rows={3}
          maxLength={10_000}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder="What is this project about?"
        />
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-700">Visibility</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {VISIBILITY_OPTIONS.map(({ value, label, text, icon: Icon }) => (
              <label
                key={value}
                className={cn(
                  "flex cursor-pointer gap-3 rounded-lg p-3 ring-1 transition-colors ring-inset",
                  form.visibility === value ? "bg-indigo-50/60 ring-2 ring-indigo-600" : "ring-slate-200 hover:bg-slate-50",
                )}
              >
                <input
                  type="radio"
                  name="visibility"
                  value={value}
                  checked={form.visibility === value}
                  onChange={() => setForm({ ...form, visibility: value })}
                  className="sr-only"
                />
                <Icon className={cn("mt-0.5 size-4 shrink-0", form.visibility === value ? "text-indigo-600" : "text-slate-400")} />
                <span>
                  <span className="block text-sm font-medium text-slate-900">{label}</span>
                  <span className="block text-xs text-slate-500">{text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
