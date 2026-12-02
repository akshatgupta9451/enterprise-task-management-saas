import { createSelector } from "@reduxjs/toolkit";
import { useCallback } from "react";
import { useDispatch, useSelector } from "react-redux";

import type { ToastKind } from "./uiSlice";
import { toastShown } from "./uiSlice";
import { projectSelectors } from "./projectsSlice";
import type { AppDispatch, RootState } from "./index";

export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();

export const selectCurrentOrg = (s: RootState) => s.org.orgs.find((o) => o.id === s.org.currentOrgId) ?? null;

/** The current org's id; only call inside authenticated routes, where an org is guaranteed. */
export function useOrgId(): string {
  const id = useAppSelector((s) => s.org.currentOrgId);
  if (!id) throw new Error("useOrgId called without a current organization");
  return id;
}

export const selectActiveProjects = createSelector([projectSelectors.selectAll], (projects) =>
  projects.filter((p) => !p.archived_at),
);

export function useToast() {
  const dispatch = useAppDispatch();
  return useCallback((kind: ToastKind, message: string) => dispatch(toastShown(kind, message)), [dispatch]);
}
