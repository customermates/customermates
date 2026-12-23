"use client";

import type { ReactNode } from "react";
import type { AppMode } from "@/core/config/environment";
import type { RoutingLocale } from "@/i18n/locale-registry";

import { createContext, useContext, useLayoutEffect, useState } from "react";

import { EntryStore } from "@/app/stores/entry.store";
import { initializeNavigationHistoryGuard } from "@/components/modal/navigation-history-guard";
import { NavigationGuardProvider } from "@/core/stores/navigation-guard.context";
import { RootStoreContext } from "@/core/stores/root-store.provider";

const EntryStoreContext = createContext<EntryStore | null>(null);

type Props = {
  appMode: AppMode;
  children: ReactNode;
  locale: RoutingLocale;
};

export function EntryStoreProvider({ appMode, children, locale }: Props) {
  const [entryStore] = useState(() => new EntryStore(appMode, locale));

  useLayoutEffect(() => {
    initializeNavigationHistoryGuard();
  }, []);

  return (
    <EntryStoreContext.Provider value={entryStore}>
      <RootStoreContext.Provider value={entryStore.asRootStore}>
        <NavigationGuardProvider guard={entryStore.navigationGuard}>{children}</NavigationGuardProvider>
      </RootStoreContext.Provider>
    </EntryStoreContext.Provider>
  );
}

export function useEntryStore() {
  const entryStore = useContext(EntryStoreContext);

  if (!entryStore) throw new Error("useEntryStore must be used within an EntryStoreProvider");

  return entryStore;
}
