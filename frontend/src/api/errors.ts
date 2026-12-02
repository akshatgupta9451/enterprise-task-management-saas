import axios from "axios";

import type { ProblemDetails } from "./types";

const FIELD_LABELS: Record<string, string> = {
  full_name: "Full name",
  organization_name: "Organization name",
  due_date: "Due date",
  workspace_id: "Workspace",
};

function fieldLabel(loc: (string | number)[]): string {
  const field = String(loc[loc.length - 1] ?? "");
  return FIELD_LABELS[field] ?? field.charAt(0).toUpperCase() + field.slice(1).replace(/_/g, " ");
}

/** A human-readable message for anything thrown by an API call or a rejected thunk. */
export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (typeof err === "string") return err;
  if (axios.isAxiosError(err)) {
    if (!err.response) return "Can't reach the server. Check your connection and try again.";
    const body = err.response.data as Partial<ProblemDetails> | undefined;
    if (body?.errors?.length) {
      return body.errors.map((e) => `${fieldLabel(e.loc)}: ${e.msg.replace(/^Value error, /, "")}`).join(" · ");
    }
    if (body?.detail) return body.detail;
    return fallback;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
