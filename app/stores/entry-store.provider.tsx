"use client";

import type { ReactNode } from "react";
import type { AppMode } from "@/core/config/environment";
import type { RoutingLocale } from "@/i18n/locale-registry";

import { createContext, useContext, useState } from "react";

import { EntryStore } from "@/app/stores/entry.store";
import { StoreContexts } from "@/app/stores/store-contexts";

const EntryStoreContext = createContext<EntryStore | null>(null);

type Props = {
  appMode: AppMode;
  children: ReactNode;
  locale: RoutingLocale;
};

export function EntryStoreProvider({ appMode, children, locale }: Props) {
  const [entryStore] = useState(() => new EntryStore(appMode, locale));

  return (
    <EntryStoreContext.Provider value={entryStore}>
      <StoreContexts rootStore={entryStore.asRootStore}>{children}</StoreContexts>
    </EntryStoreContext.Provider>
  );
}

export function useEntryStore() {
  const entryStore = useContext(EntryStoreContext);

  if (!entryStore) throw new Error("useEntryStore must be used within an EntryStoreProvider");

  return entryStore;
}
