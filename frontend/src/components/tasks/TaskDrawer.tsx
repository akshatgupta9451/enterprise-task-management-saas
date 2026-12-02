import { Trash2, UserMinus, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import type { Project, Task, TaskPriority, TaskStatus, TaskUpdate } from "@/api/types";
import { Button, IconButton } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input, Select, Textarea } from "@/components/ui/Field";
import { Drawer } from "@/components/ui/Overlay";
import { formatDateTime } from "@/lib/format";
import { PRIORITIES, PRIORITY_META, STATUSES, STATUS_META, taskKey } from "@/lib/taskMeta";
import { useAppDispatch, useAppSelector, useOrgId, useToast } from "@/store/hooks";
import { assignTask, changeTaskStatus, deleteTask, taskSelectors, updateTask } from "@/store/tasksSlice";

import { AssigneeAvatar, assigneeLabel, DueDate } from "./TaskBits";
import { TaskComments } from "./TaskComments";

interface TaskDrawerProps {
  taskId: string | null;
  project: Project | undefined;
  readOnly: boolean;
  onClose: () => void;
}

type FormState = { title: string; description: string; priority: TaskPriority; due_date: string };

function toForm(task: Task): FormState {
  return { title: task.title, description: task.description ?? "", priority: task.priority, due_date: task.due_date ?? "" };
}

/** Only the fields that actually changed, in PATCH form. */
function diff(task: Task, form: FormState): TaskUpdate {
  const changes: TaskUpdate = {};
  if (form.title.trim() !== task.title) changes.title = form.title.trim();
  if ((form.description.trim() || null) !== task.description) changes.description = form.description.trim() || null;
  if (form.priority !== task.priority) changes.priority = form.priority;
  if ((form.due_date || null) !== task.due_date) changes.due_date = form.due_date || null;
  return changes;
}

export function TaskDrawer({ taskId, project, readOnly, onClose }: TaskDrawerProps) {
  const dispatch = useAppDispatch();
  const orgId = useOrgId();
  const toast = useToast();
  const me = useAppSelector((s) => s.auth.user);
  const task = useAppSelector((s) => (taskId ? taskSelectors.selectById(s, taskId) : undefined));

  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Reset the form whenever a different task is opened.
  useEffect(() => {
    setForm(task ? toForm(task) : null);
  }, [task?.id]);

  const changes = useMemo(() => (task && form ? diff(task, form) : {}), [task, form]);
  const dirty = Object.keys(changes).length > 0;

  if (!task || !form) return null;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!task || !dirty) return;
    if (!form?.title.trim()) {
      toast("error", "Title can't be empty.");
      return;
    }
    setSaving(true);
    try {
      const updated = await dispatch(updateTask({ orgId, taskId: task.id, changes })).unwrap();
      setForm(toForm(updated));
      toast("success", "Task updated");
    } catch (err) {
      toast("error", String(err));
    } finally {
      setSaving(false);
    }
  }

  async function setStatus(status: TaskStatus) {
    if (!task || status === task.status) return;
    try {
      await dispatch(changeTaskStatus({ orgId, taskId: task.id, status, previous: task.status })).unwrap();
    } catch (err) {
      toast("error", String(err));
    }
  }

  async function setAssignee(assigneeId: string | null) {
    if (!task) return;
    setAssigning(true);
    try {
      await dispatch(assignTask({ orgId, taskId: task.id, assigneeId })).unwrap();
      toast("success", assigneeId ? "Assigned to you" : "Task unassigned");
    } catch (err) {
      toast("error", String(err));
    } finally {
      setAssigning(false);
    }
  }

  const isMine = me !== null && task.assignee_id === me.id;

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        title={taskKey(project, task)}
        headerActions={
          !readOnly && (
            <IconButton label="Delete task" onClick={() => setConfirmDelete(true)} className="hover:bg-red-50 hover:text-red-600">
              <Trash2 className="size-[18px]" />
            </IconButton>
          )
        }
        footer={
          !readOnly && (
            <>
              <Button variant="secondary" disabled={!dirty || saving} onClick={() => setForm(toForm(task))}>
                Discard
              </Button>
              <Button type="submit" form="task-edit-form" disabled={!dirty} loading={saving}>
                Save changes
              </Button>
            </>
          )
        }
      >
        <form id="task-edit-form" onSubmit={save} className="space-y-6 px-5 py-5">
          <Textarea
            aria-label="Title"
            rows={2}
            maxLength={500}
            readOnly={readOnly}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="-mx-2 resize-none px-2 text-xl font-semibold shadow-none ring-0 [field-sizing:content] hover:bg-slate-50 focus:bg-white focus:ring-2"
          />

          {/* Quick actions apply immediately via the dedicated status/assignee endpoints. */}
          <dl className="grid grid-cols-[7rem_1fr] items-center gap-x-4 gap-y-3 text-sm">
            <dt className="text-slate-500">Status</dt>
            <dd>
              <div className="flex flex-wrap gap-1.5">
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={readOnly}
                    onClick={() => setStatus(s)}
                    aria-pressed={task.status === s}
                    className={
                      task.status === s
                        ? "inline-flex items-center gap-1.5 rounded-md bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-700 ring-1 ring-indigo-600/30 ring-inset"
                        : "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-500 ring-1 ring-slate-200 ring-inset hover:bg-slate-50 disabled:hover:bg-transparent"
                    }
                  >
                    <span className={`size-1.5 rounded-full ${STATUS_META[s].dot}`} />
                    {STATUS_META[s].label}
                  </button>
                ))}
              </div>
            </dd>

            <dt className="text-slate-500">Assignee</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <AssigneeAvatar assigneeId={task.assignee_id} me={me} />
              <span className="text-slate-700">{assigneeLabel(task.assignee_id, me)}</span>
              {!readOnly && me && (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={assigning}
                  icon={isMine ? <UserMinus className="size-3.5" /> : <UserPlus className="size-3.5" />}
                  onClick={() => setAssignee(isMine ? null : me.id)}
                >
                  {isMine ? "Unassign" : "Assign to me"}
                </Button>
              )}
              {!readOnly && task.assignee_id && !isMine && (
                <Button size="sm" variant="ghost" disabled={assigning} onClick={() => setAssignee(null)}>
                  Unassign
                </Button>
              )}
            </dd>

            {task.completed_at && (
              <>
                <dt className="text-slate-500">Completed</dt>
                <dd className="text-slate-700">{formatDateTime(task.completed_at)}</dd>
              </>
            )}
          </dl>

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Priority"
              disabled={readOnly}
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
              disabled={readOnly}
              value={form.due_date}
              onChange={(e) => setForm({ ...form, due_date: e.target.value })}
              hint={task.due_date ? <DueDate task={task} /> : undefined}
            />
          </div>

          <Textarea
            label="Description"
            rows={8}
            maxLength={50_000}
            readOnly={readOnly}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder={readOnly ? "No description" : "Add more detail…"}
          />

          <p className="border-t border-slate-100 pt-4 text-xs text-slate-400">
            Created {formatDateTime(task.created_at)} · Updated {formatDateTime(task.updated_at)}
          </p>
        </form>
        <TaskComments taskId={task.id} readOnly={readOnly} />
      </Drawer>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete task?"
        message={`${taskKey(project, task)} "${task.title}" and all of its subtasks will be deleted.`}
        onConfirm={async () => {
          try {
            await dispatch(deleteTask({ orgId, taskId: task.id })).unwrap();
            toast("success", "Task deleted");
            onClose();
          } catch (err) {
            toast("error", String(err));
            throw err;
          }
        }}
      />
    </>
  );
}
