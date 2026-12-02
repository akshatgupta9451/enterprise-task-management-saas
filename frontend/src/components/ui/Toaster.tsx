import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useEffect } from "react";

import { cn } from "@/lib/cn";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { toastDismissed, type Toast } from "@/store/uiSlice";

const ICONS = {
  success: <CheckCircle2 className="size-5 text-emerald-500" />,
  error: <XCircle className="size-5 text-red-500" />,
  info: <Info className="size-5 text-indigo-500" />,
};

function ToastItem({ toast }: { toast: Toast }) {
  const dispatch = useAppDispatch();
  useEffect(() => {
    const id = setTimeout(() => dispatch(toastDismissed(toast.id)), toast.kind === "error" ? 6000 : 3500);
    return () => clearTimeout(id);
  }, [dispatch, toast.id, toast.kind]);

  return (
    <div
      role={toast.kind === "error" ? "alert" : "status"}
      className={cn(
        "animate-scale-in pointer-events-auto flex w-full items-start gap-3 rounded-xl bg-white p-3.5 shadow-lg ring-1 ring-slate-900/10",
      )}
    >
      {ICONS[toast.kind]}
      <p className="flex-1 pt-0.5 text-sm text-slate-700">{toast.message}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => dispatch(toastDismissed(toast.id))}
        className="rounded p-0.5 text-slate-400 hover:text-slate-600"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

export function Toaster() {
  const toasts = useAppSelector((s) => s.ui.toasts);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end">
      <div className="flex w-full max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} />
        ))}
      </div>
    </div>
  );
}
