import axios from "axios";
import { ArrowLeft, Info, RefreshCw, Sparkles, Wand2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import { aiApi } from "@/api/endpoints";
import { errorMessage } from "@/api/errors";
import type { TaskDraft, TaskPriority } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/Display";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Overlay";
import { Skeleton } from "@/components/ui/Spinner";
import { formatDueDate, parseISODate } from "@/lib/format";
import { PRIORITIES, PRIORITY_META } from "@/lib/taskMeta";
import { selectActiveProjects, useAppDispatch, useAppSelector, useOrgId, useToast } from "@/store/hooks";
import { createTask } from "@/store/tasksSlice";

const EXAMPLES = [
  "Create a marketing website task for next Friday",
  "Urgent: fix the checkout bug before tomorrow's release",
  "Plan the Q1 team offsite, sometime in the next two weeks",
];

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Friendlier errors for the cases users actually hit. */
function aiErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 503) return errorMessage(err, "The AI assistant isn't available right now.");
    if (status === 429) {
      const wait = Number(err.response?.headers["retry-after"]);
      return `${errorMessage(err)}${wait ? ` (about ${wait}s)` : ""}`;
    }
  }
  return errorMessage(err);
}

interface Form {
  title: string;
  description: string;
  priority: TaskPriority;
  due_date: string;
  project_id: string;
  assignToMe: boolean;
}

const toForm = (d: TaskDraft, fallbackProject: string): Form => ({
  title: d.title,
  description: d.description ?? "",
  priority: d.priority,
  due_date: d.due_date ?? "",
  project_id: d.project_id ?? fallbackProject,
  assignToMe: false,
});

/**
 * "Describe it, review it, create it." The assistant drafts title, description, priority
 * and deadline from a sentence; every field stays editable and nothing is saved until
 * the user clicks Create.
 */
export function AiTaskModal({ open, onClose, defaultProjectId }: { open: boolean; onClose: () => void; defaultProjectId?: string }) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const orgId = useOrgId();
  const toast = useToast();
  const me = useAppSelector((s) => s.auth.user);
  const projects = useAppSelector(selectActiveProjects);

  const [prompt, setPrompt] = useState("");
  const [scope, setScope] = useState(""); // "" = let the assistant choose
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [generating, setGenerating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (!open) return;
    setPrompt("");
    setScope(defaultProjectId ?? "");
    setDraft(null);
    setForm(null);
    setError(null);
  }, [open, defaultProjectId]);

  async function generate(e?: FormEvent) {
    e?.preventDefault();
    if (prompt.trim().length < 3 || generating) return;
    const id = ++requestId.current;
    setGenerating(true);
    setError(null);
    try {
      const result = await aiApi.draftTask(orgId, { prompt: prompt.trim(), timezone: TIME_ZONE, project_id: scope || undefined });
      if (id !== requestId.current) return; // closed or superseded meanwhile
      setDraft(result);
      setForm(toForm(result, scope)); // unmatched -> empty, so the user picks rather than us guessing
    } catch (err) {
      if (id === requestId.current) setError(aiErrorMessage(err));
    } finally {
      if (id === requestId.current) setGenerating(false);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!form || !form.title.trim() || !form.project_id) return;
    setCreating(true);
    setError(null);
    try {
      const task = await dispatch(
        createTask({
          orgId,
          projectId: form.project_id,
          data: {
            title: form.title.trim(),
            description: form.description.trim() || null,
            priority: form.priority,
            due_date: form.due_date || null,
            assignee_id: form.assignToMe && me ? me.id : null,
          },
        }),
      ).unwrap();
      const project = projects.find((p) => p.id === form.project_id);
      toast("success", `Created ${project ? `${project.key}-${task.number}` : "task"}`);
      close();
      navigate(`/tasks?project=${form.project_id}&task=${task.id}`);
    } catch (err) {
      setError(String(err));
    } finally {
      setCreating(false);
    }
  }

  function close() {
    requestId.current += 1; // ignore any in-flight draft
    setGenerating(false);
    onClose();
  }

  const reviewing = form !== null && draft !== null;

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={reviewing ? "Review your task" : "Create a task with AI"}
      description={reviewing ? "Drafted by AI. Check it over and edit anything before creating." : "Describe the task in your own words; the assistant fills in the details."}
      footer={
        reviewing ? (
          <>
            <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => (setDraft(null), setForm(null))} className="sm:mr-auto">
              Edit request
            </Button>
            {/* Distinct keys: don't let React morph the step-1 buttons into these (visible color flash). */}
            <Button key="regenerate" variant="secondary" icon={<RefreshCw className="size-4" />} loading={generating} onClick={() => generate()}>
              Regenerate
            </Button>
            <Button key="create" type="submit" form="ai-review-form" loading={creating} disabled={!form.title.trim() || !form.project_id}>
              Create task
            </Button>
          </>
        ) : (
          <>
            <Button key="cancel" variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button key="generate" type="submit" form="ai-prompt-form" icon={<Sparkles className="size-4" />} loading={generating} disabled={prompt.trim().length < 3}>
              Generate task
            </Button>
          </>
        )
      }
    >
      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} />
        </div>
      )}

      {!reviewing ? (
        <form id="ai-prompt-form" onSubmit={generate} className="space-y-4">
          <Textarea
            label="What needs to be done?"
            autoFocus
            rows={3}
            maxLength={2000}
            value={prompt}
            disabled={generating}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void generate();
            }}
            placeholder={EXAMPLES[0]}
            hint="⌘/Ctrl + Enter to generate"
          />
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                disabled={generating}
                onClick={() => setPrompt(ex)}
                className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 transition-colors hover:bg-indigo-50 hover:text-indigo-700"
              >
                {ex}
              </button>
            ))}
          </div>
          <Select label="Project" value={scope} disabled={generating} onChange={(e) => setScope(e.target.value)}>
            <option value="">Let the assistant suggest one</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.key})
              </option>
            ))}
          </Select>
          {generating && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-4" aria-live="polite">
              <p className="flex items-center gap-2 text-sm text-indigo-700">
                <Wand2 className="size-4 animate-pulse" /> Drafting your task…
              </p>
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          )}
          <p className="flex gap-1.5 text-xs text-slate-500">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            Your request, today's date and your project names are sent to Claude (Anthropic) to draft the task. Nothing is created
            until you confirm.
          </p>
        </form>
      ) : (
        <form id="ai-review-form" onSubmit={create} className="space-y-4">
          {draft.assumptions.length > 0 && (
            <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
              <p className="font-medium">Please double-check</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {draft.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
          <Input
            label="Title"
            required
            maxLength={500}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <Textarea
            label="Description"
            rows={4}
            maxLength={50_000}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="No description"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as TaskPriority })}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </Select>
            <Input
              label="Deadline"
              type="date"
              value={form.due_date}
              onChange={(e) => setForm({ ...form, due_date: e.target.value })}
              hint={
                form.due_date
                  ? `${parseISODate(form.due_date).toLocaleDateString(undefined, { weekday: "long" })} · ${formatDueDate(form.due_date)}`
                  : "No deadline"
              }
            />
          </div>
          <Select
            label="Project"
            required
            value={form.project_id}
            onChange={(e) => setForm({ ...form, project_id: e.target.value })}
            hint={!draft.project_id && !scope ? "The assistant didn't match a project. Pick one." : undefined}
          >
            {!form.project_id && <option value="">Choose a project…</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.key})
              </option>
            ))}
          </Select>
          {me && (
            <Checkbox label="Assign to me" checked={form.assignToMe} onChange={(e) => setForm({ ...form, assignToMe: e.target.checked })} />
          )}
        </form>
      )}
    </Modal>
  );
}
