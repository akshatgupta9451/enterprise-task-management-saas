import { twMerge } from "tailwind-merge";

/**
 * Join class names, skipping falsy values. Later Tailwind classes win over
 * conflicting earlier ones, so callers can override component defaults.
 */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return twMerge(classes.filter(Boolean).join(" "));
}
