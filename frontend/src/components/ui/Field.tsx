import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

const CONTROL =
  "block w-full rounded-lg border-0 bg-white text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 " +
  "placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 " +
  "disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";

const INVALID = "ring-red-400 focus:ring-red-500";

interface FieldProps {
  label?: string;
  hint?: ReactNode;
  error?: string | null;
  className?: string;
  /** Rendered after the label, e.g. a "Forgot password?" link. */
  labelAside?: ReactNode;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}

/** Label + control + hint/error, with the ids wired up for screen readers. */
export function Field({ label, hint, error, className, labelAside, children }: FieldProps) {
  const id = useId();
  const messageId = `${id}-message`;
  const message = error || hint;
  return (
    <div className={className}>
      {(label || labelAside) && (
        <div className="mb-1.5 flex items-center justify-between">
          {label && (
            <label htmlFor={id} className="text-sm font-medium text-slate-700">
              {label}
            </label>
          )}
          {labelAside}
        </div>
      )}
      {children(id, message ? messageId : undefined)}
      {message && (
        <p id={messageId} className={cn("mt-1.5 text-xs", error ? "text-red-600" : "text-slate-500")}>
          {message}
        </p>
      )}
    </div>
  );
}

type WithField<T> = T & { label?: string; hint?: ReactNode; error?: string | null; fieldClassName?: string };

export function Input({ label, hint, error, fieldClassName, className, ...rest }: WithField<InputHTMLAttributes<HTMLInputElement>>) {
  return (
    <Field label={label} hint={hint} error={error} className={fieldClassName}>
      {(id, describedBy) => (
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(CONTROL, "h-10 px-3", error && INVALID, className)}
          {...rest}
        />
      )}
    </Field>
  );
}

export function Textarea({
  label,
  hint,
  error,
  fieldClassName,
  className,
  ...rest
}: WithField<TextareaHTMLAttributes<HTMLTextAreaElement>>) {
  return (
    <Field label={label} hint={hint} error={error} className={fieldClassName}>
      {(id, describedBy) => (
        <textarea
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(CONTROL, "px-3 py-2", error && INVALID, className)}
          {...rest}
        />
      )}
    </Field>
  );
}

export function Select({
  label,
  hint,
  error,
  fieldClassName,
  className,
  children,
  ...rest
}: WithField<SelectHTMLAttributes<HTMLSelectElement>>) {
  return (
    <Field label={label} hint={hint} error={error} className={fieldClassName}>
      {(id, describedBy) => (
        <select
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(CONTROL, "h-10 pr-8 pl-3", error && INVALID, className)}
          {...rest}
        >
          {children}
        </select>
      )}
    </Field>
  );
}

/** Compact select for toolbars (no label row). */
export function FilterSelect({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(CONTROL, "h-9 pr-8 pl-3", className)} {...rest}>
      {children}
    </select>
  );
}

export function Checkbox({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700 select-none">
      <input
        type="checkbox"
        className="size-4 rounded border-slate-300 text-indigo-600 accent-indigo-600 focus:ring-indigo-600"
        {...rest}
      />
      {label}
    </label>
  );
}
