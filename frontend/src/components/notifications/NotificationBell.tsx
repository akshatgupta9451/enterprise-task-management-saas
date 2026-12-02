import { Bell, BellOff, CheckCheck, CircleDot, MessageSquare, UserPlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import type { AppNotification } from "@/api/types";
import { Avatar } from "@/components/ui/Display";
import { Spinner } from "@/components/ui/Spinner";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { describeNotification, notificationHref } from "@/lib/notificationText";
import { useAppDispatch, useAppSelector, useOrgId } from "@/store/hooks";
import { markAllNotificationsRead, notificationSelectors, setNotificationRead } from "@/store/notificationsSlice";

const TYPE_ICON = {
  task_assigned: { icon: UserPlus, tone: "bg-indigo-600" },
  task_status_changed: { icon: CircleDot, tone: "bg-sky-600" },
  task_commented: { icon: MessageSquare, tone: "bg-emerald-600" },
} as const;

function NotificationItem({ n, onOpen, onToggleRead }: { n: AppNotification; onOpen: () => void; onToggleRead: () => void }) {
  const { actor, action, target, detail } = describeNotification(n);
  const meta = TYPE_ICON[n.type as keyof typeof TYPE_ICON] ?? TYPE_ICON.task_status_changed;
  const Icon = meta.icon;
  const unread = !n.read_at;

  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none",
          unread && "bg-indigo-50/40",
        )}
      >
        <span className="relative mt-0.5 shrink-0">
          <Avatar name={actor} seed={n.actor_id ?? actor} />
          <span className={cn("absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full text-white ring-2 ring-white", meta.tone)}>
            <Icon className="size-2.5" />
          </span>
        </span>
        <span className="min-w-0 flex-1 pr-5">
          <span className="block text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{actor}</span> {action}{" "}
            <span className="font-medium text-slate-900">{target}</span>
          </span>
          {detail && <span className="mt-0.5 block truncate text-sm text-slate-500">{detail}</span>}
          <time dateTime={n.created_at} title={new Date(n.created_at).toLocaleString()} className="mt-1 block text-xs text-slate-400">
            {relativeTime(n.created_at)}
          </time>
        </span>
      </button>
      {/* Read toggle: a dot when unread; on hover/focus it marks read or unread. */}
      <button
        type="button"
        onClick={onToggleRead}
        aria-label={unread ? "Mark as read" : "Mark as unread"}
        title={unread ? "Mark as read" : "Mark as unread"}
        className="absolute top-3.5 right-3 flex size-5 items-center justify-center rounded-full hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-indigo-600"
      >
        <span
          className={cn(
            "size-2 rounded-full transition",
            unread ? "bg-indigo-600" : "bg-transparent ring-1 ring-slate-300 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
          )}
        />
      </button>
    </li>
  );
}

export function NotificationBell() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const orgId = useOrgId();
  const all = useAppSelector(notificationSelectors.selectAll);
  const { unreadCount, status, connection } = useAppSelector((s) => s.notifications);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"all" | "unread">("all");
  const ref = useRef<HTMLDivElement>(null);

  const items = useMemo(() => (tab === "unread" ? all.filter((n) => !n.read_at) : all), [all, tab]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function openNotification(n: AppNotification) {
    if (!n.read_at) void dispatch(setNotificationRead({ orgId, id: n.id, read: true }));
    const href = notificationHref(n);
    setOpen(false);
    if (href) navigate(href);
  }

  const badge = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
        className="relative inline-flex size-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600"
      >
        <Bell className="size-5" />
        {unreadCount > 0 && (
          <span
            key={badge} // re-mount to replay the pop animation when the count changes
            className="animate-scale-in absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white ring-2 ring-white tabular-nums"
          >
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="animate-scale-in fixed inset-x-2 top-14 z-40 flex max-h-[min(36rem,calc(100dvh-5rem))] flex-col overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-slate-900/10 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[26rem]"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 pt-3.5 pb-2">
            <div className="flex items-center gap-2">
              <h2 className="font-semibold text-slate-900">Notifications</h2>
              <span
                className="inline-flex items-center gap-1 text-xs text-slate-500"
                title={connection === "live" ? "Updates arrive instantly" : "Reconnecting; updates will catch up"}
              >
                <span className={cn("size-1.5 rounded-full", connection === "live" ? "bg-emerald-500" : "bg-amber-500 animate-pulse")} />
                {connection === "live" ? "Live" : "Reconnecting…"}
              </span>
            </div>
            <button
              type="button"
              disabled={unreadCount === 0}
              onClick={() => void dispatch(markAllNotificationsRead(orgId))}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent"
            >
              <CheckCheck className="size-3.5" /> Mark all as read
            </button>
          </div>
          <div className="flex gap-1 border-b border-slate-100 px-3" role="tablist">
            {(["all", "unread"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "-mb-px border-b-2 px-2 py-2 text-sm font-medium capitalize transition-colors",
                  tab === t ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800",
                )}
              >
                {t}
                {t === "unread" && unreadCount > 0 && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-xs text-slate-600">{unreadCount}</span>}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {status === "loading" && all.length === 0 ? (
              <div className="flex justify-center py-12">
                <Spinner className="text-slate-400" />
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
                <BellOff className="size-6 text-slate-300" />
                <p className="text-sm font-medium text-slate-700">{tab === "unread" ? "You're all caught up" : "No notifications yet"}</p>
                <p className="text-xs text-slate-500">Assignments, status changes and comments on your tasks show up here instantly.</p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {items.map((n) => (
                  <NotificationItem
                    key={n.id}
                    n={n}
                    onOpen={() => openNotification(n)}
                    onToggleRead={() => void dispatch(setNotificationRead({ orgId, id: n.id, read: !n.read_at }))}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
