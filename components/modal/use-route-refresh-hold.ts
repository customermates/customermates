"use client";

import { useEffect } from "react";

import { useRootStore } from "@/core/stores/root-store.provider";

export function useRouteRefreshHold(isHeld: boolean): void {
  const { navigationGuard } = useRootStore();

  useEffect(() => {
    if (!isHeld) return;
    const unfinishedWork = { withUnsavedChangesGuard: false, hasUnsavedChanges: false, isLoading: true };
    navigationGuard.register(unfinishedWork);
    return () => navigationGuard.unregister(unfinishedWork);
  }, [isHeld, navigationGuard]);
}
