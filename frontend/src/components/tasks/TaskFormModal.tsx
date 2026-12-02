import { useEffect, useState, type FormEvent } from "react";

import type { Project, TaskPriority, TaskStatus } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/Display";
import { Input, Select, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Overlay";
import { PRIORITIES, PRIORITY_META, STATUSES, STATUS_META } from "@/lib/taskMeta";
import { selectActiveProjects, useAppDispatch, useAppSelector, useOrgId, useToast } from "@/store/hooks";
import { createTask } from "@/store/tasksSlice";

interface TaskFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Fixed project; when omitted (global "Create"), the user picks one. */
  project?: Project;
  initialStatus?: TaskStatus;
}

const emptyForm = (status: TaskStatus) => ({
  title: "",
  description: "",
  status,
  priority: "none" as TaskPriority,
  due_date: "",
  assignToMe: false,
});

export function TaskFormModal({ open, onClose, project, initialStatus = "todo" }: TaskFormModalProps) {
  const dispatch = useAppDispatch();
  const orgId = useOrgId();
  const me = useAppSelector((s) => s.auth.user);
  const toast = useToast();
  const activeProjects = useAppSelector(selectActiveProjects);
  const [pickedId, setPickedId] = useState("");
  const target = project ?? activeProjects.find((p) => p.id === pickedId) ?? activeProjects[0];
  const [form, setForm] = useState(() => emptyForm(initialStatus));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(emptyForm(initialStatus));
      setError(null);
      setPickedId("");
    }
  }, [open, initialStatus]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!target) {
      setError("Create a project first.");
      return;
    }
    if (!form.title.trim()) {
      setError("Give the task a title.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const task = await dispatch(
        createTask({
          orgId,
          projectId: target.id,
          data: {
            title: form.title.trim(),
            description: form.description.trim() || null,
            status: form.status,
            priority: form.priority,
            due_date: form.due_date || null,
            assignee_id: form.assignToMe && me ? me.id : null,
          },
        }),
      ).unwrap();
      toast("success", `Created ${target.key}-${task.number}`);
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
      title="New task"
      description={project ? `in ${project.name}` : undefined}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" loading={saving}>
            Create task
          </Button>
        </>
      }
    >
      <form id="task-form" onSubmit={submit} className="space-y-4">
        {error && <ErrorBanner message={error} />}
        {!project && (
          <Select label="Project" value={target?.id ?? ""} onChange={(e) => setPickedId(e.target.value)}>
            {activeProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.key})
              </option>
            ))}
          </Select>
        )}
        <Input
          label="Title"
          required
          autoFocus
          maxLength={500}
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          placeholder="What needs to be done?"
        />
        <Textarea
          label="Description"
          rows={4}
          maxLength={50_000}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder="Add context, acceptance criteria, links…"
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <Select label="Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TaskStatus })}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_META[s].label}
              </option>
            ))}
          </Select>
          <Select
            label="Priority"
            value={form.priority}
            onChange={(e) => setForm({ ...form, priority: e.target.value as TaskPriority })}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_META[p].label}
              </option>
            ))}
          </Select>
          <Input
            label="Due date"
            type="date"
            value={form.due_date}
            onChange={(e) => setForm({ ...form, due_date: e.target.value })}
          />
        </div>
        <Select
          label="Assignee"
          value={form.assignToMe ? "me" : ""}
          onChange={(e) => setForm({ ...form, assignToMe: e.target.value === "me" })}
        >
          <option value="">Unassigned</option>
          {me && <option value="me">{me.full_name} (you)</option>}
        </Select>
      </form>
    </Modal>
  );
}
