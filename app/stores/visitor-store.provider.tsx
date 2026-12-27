"use client";

import type { ReactNode } from "react";
import type { AppMode } from "@/core/config/environment";
import type { RoutingLocale } from "@/i18n/locale-registry";

import { useEffect, useState } from "react";

import { StoreContexts } from "@/app/stores/store-contexts";
import { VisitorStore } from "@/app/stores/visitor.store";

type Props = {
  appMode: AppMode;
  children: ReactNode;
  locale: RoutingLocale;
};

export function VisitorStoreProvider({ appMode, children, locale }: Props) {
  const [visitorStore] = useState(() => new VisitorStore(appMode, locale));

  useEffect(() => {
    visitorStore.intlStore.markClientHydrated();
  }, [visitorStore]);

  return <StoreContexts rootStore={visitorStore.asRootStore}>{children}</StoreContexts>;
}
