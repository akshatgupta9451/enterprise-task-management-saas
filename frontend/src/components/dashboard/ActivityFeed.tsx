import { CheckCircle2, CirclePlus, PencilLine } from "lucide-react";
import { Link } from "react-router";

import type { Project, User } from "@/api/types";
import { Card } from "@/components/ui/Display";
import { Skeleton } from "@/components/ui/Spinner";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { taskKey } from "@/lib/taskMeta";

import type { ActivityEvent } from "./useDashboard";

const KIND = {
  created: { icon: CirclePlus, tone: "bg-indigo-50 text-indigo-600" },
  completed: { icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-600" },
  updated: { icon: PencilLine, tone: "bg-slate-100 text-slate-500" },
};

function Sentence({ event, me, keyLabel }: { event: ActivityEvent; me: User | null; keyLabel: string }) {
  const key = <span className="font-medium text-slate-900">{keyLabel}</span>;
  if (event.kind === "created") {
    const who = event.actorId && event.actorId === me?.id ? "You" : "A teammate";
    return (
      <>
        <span className="font-medium text-slate-900">{who}</span> created {key}
      </>
    );
  }
  return (
    <>
      {key} was {event.kind === "completed" ? "completed" : "updated"}
    </>
  );
}

export function ActivityFeed({
  events,
  projects,
  me,
  refreshing,
  rangeLabel,
}: {
  events: ActivityEvent[] | undefined;
  projects: Map<string, Project>;
  me: User | null;
  refreshing?: boolean;
  rangeLabel: string;
}) {
  return (
    <Card className="flex flex-col">
      <div className="px-5 pt-4">
        <h2 className="font-semibold text-slate-900">Recent activity</h2>
        <p className="mt-0.5 text-xs text-slate-500">Task changes, {rangeLabel}</p>
      </div>
      <div className={cn("flex-1 px-5 pt-3 pb-4 transition-opacity", refreshing && "opacity-50")}>
        {!events ? (
          <div className="space-y-4 pt-1">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">No activity in this period.</p>
        ) : (
          <ol className="relative max-h-[26rem] space-y-1 overflow-y-auto pr-1 [mask-image:linear-gradient(to_bottom,black_88%,transparent)] pb-6">
            {events.map((event, i) => {
              const { icon: Icon, tone } = KIND[event.kind];
              const project = projects.get(event.task.project_id);
              return (
                <li key={event.id} className="relative flex gap-3">
                  {/* Timeline rail */}
                  {i < events.length - 1 && <span className="absolute top-8 bottom-0 left-[13px] w-px bg-slate-200" aria-hidden="true" />}
                  <span className={cn("relative z-10 mt-1 flex size-7 shrink-0 items-center justify-center rounded-full", tone)}>
                    <Icon className="size-3.5" />
                  </span>
                  <Link
                    to={`/tasks?project=${event.task.project_id}&task=${event.task.id}`}
                    className="min-w-0 flex-1 rounded-md px-2 py-1.5 hover:bg-slate-50"
                  >
                    <p className="text-sm text-slate-600">
                      <Sentence event={event} me={me} keyLabel={taskKey(project, event.task)} />
                    </p>
                    <p className="truncate text-sm text-slate-500">{event.task.title}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      <time dateTime={event.at} title={new Date(event.at).toLocaleString()}>
                        {relativeTime(event.at)}
                      </time>
                      {project && ` · ${project.name}`}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Card>
  );
}
