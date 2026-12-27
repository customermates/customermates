"use client";

import type { ReactNode } from "react";
import type { RootStore } from "@/core/stores/root.store";

import { useLayoutEffect } from "react";

import { initializeNavigationHistoryGuard } from "@/components/modal/navigation-history-guard";
import { NavigationGuardProvider } from "@/core/stores/navigation-guard.context";
import { RootStoreContext } from "@/core/stores/root-store.provider";

type Props = {
  children: ReactNode;
  rootStore: RootStore;
};

export function StoreContexts({ children, rootStore }: Props) {
  useLayoutEffect(() => {
    initializeNavigationHistoryGuard();
  }, []);

  return (
    <RootStoreContext.Provider value={rootStore}>
      <NavigationGuardProvider guard={rootStore.navigationGuard}>{children}</NavigationGuardProvider>
    </RootStoreContext.Provider>
  );
}
