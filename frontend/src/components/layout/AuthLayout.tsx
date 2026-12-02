import { BellRing, CalendarClock, KanbanSquare, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

import { Logo } from "./Logo";

const FEATURES = [
  { icon: KanbanSquare, title: "Boards and lists", text: "Drag work across stages or scan it in a sortable list." },
  { icon: CalendarClock, title: "Deadlines that stick", text: "Due dates, overdue tracking and priorities at a glance." },
  { icon: BellRing, title: "Clear ownership", text: "Assign tasks and notify people when things change." },
  { icon: ShieldCheck, title: "Workspace permissions", text: "Private projects and roles keep the right eyes on the right work." },
];

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-white">
      <div className="flex flex-1 flex-col justify-center px-4 py-12 sm:px-6 lg:flex-none lg:px-20 xl:px-24">
        <div className="mx-auto w-full max-w-sm">
          <Logo />
          <h1 className="mt-8 text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-2 text-sm text-slate-500">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </div>

      <div className="relative hidden flex-1 overflow-hidden bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-800 lg:flex">
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />
        <div className="relative m-auto max-w-lg px-12">
          <p className="text-sm font-medium tracking-wide text-indigo-200 uppercase">Task management for teams</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white">
            Plan, track and ship work, all in one place.
          </h2>
          <ul className="mt-10 space-y-6">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white ring-1 ring-white/20">
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="block font-medium text-white">{title}</span>
                  <span className="block text-sm text-indigo-100/80">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
