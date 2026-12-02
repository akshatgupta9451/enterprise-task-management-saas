import type { Project, Task, User } from "@/api/types";
import { cn } from "@/lib/cn";
import { taskKey } from "@/lib/taskMeta";

import { AssigneeAvatar, DueDate, PriorityBadge, PriorityIcon, StatusBadge } from "./TaskBits";

interface TaskListProps {
  tasks: Task[];
  project: Project | undefined;
  me: User | null;
  onOpen: (task: Task) => void;
}

export function TaskList({ tasks, project, me, onOpen }: TaskListProps) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      {/* Table on md+ */}
      <table className="hidden w-full text-sm md:table">
        <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
          <tr>
            <th className="w-24 px-4 py-2.5">Key</th>
            <th className="px-4 py-2.5">Title</th>
            <th className="w-36 px-4 py-2.5">Status</th>
            <th className="w-36 px-4 py-2.5">Priority</th>
            <th className="w-32 px-4 py-2.5">Due</th>
            <th className="w-20 px-4 py-2.5 text-center">Assignee</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {tasks.map((task) => (
            <tr
              key={task.id}
              onClick={() => onOpen(task)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpen(task);
                }
              }}
              tabIndex={0}
              className="cursor-pointer transition-colors hover:bg-slate-50 focus-visible:bg-indigo-50/50 focus-visible:outline-none"
            >
              <td className="px-4 py-3 text-xs font-medium whitespace-nowrap text-slate-400">{taskKey(project, task)}</td>
              <td className={cn("max-w-0 truncate px-4 py-3 font-medium text-slate-800", task.status === "done" && "text-slate-500")}>
                {task.title}
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={task.status} />
              </td>
              <td className="px-4 py-3">
                <PriorityBadge priority={task.priority} />
              </td>
              <td className="px-4 py-3">
                <DueDate task={task} />
                {!task.due_date && <span className="text-xs text-slate-300">—</span>}
              </td>
              <td className="px-4 py-3 text-center">
                <AssigneeAvatar assigneeId={task.assignee_id} me={me} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Stacked rows on mobile */}
      <ul className="divide-y divide-slate-100 md:hidden">
        {tasks.map((task) => (
          <li key={task.id}>
            <button type="button" onClick={() => onOpen(task)} className="flex w-full flex-col gap-2 px-4 py-3 text-left hover:bg-slate-50">
              <div className="flex items-center gap-2">
                <PriorityIcon priority={task.priority} />
                <span className="text-xs font-medium text-slate-400">{taskKey(project, task)}</span>
                <span className="ml-auto">
                  <AssigneeAvatar assigneeId={task.assignee_id} me={me} size="xs" />
                </span>
              </div>
              <p className="text-sm font-medium text-slate-800">{task.title}</p>
              <div className="flex items-center gap-3">
                <StatusBadge status={task.status} />
                <DueDate task={task} />
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
