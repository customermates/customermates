"use client";

import type { ReactNode } from "react";

import { createContext, useContext, useEffect, useLayoutEffect, useState, useTransition } from "react";

import { useNavigationGuard } from "@/components/modal/use-navigation-guard";
import { useRootStore } from "@/core/stores/root-store.provider";
import { wikiPagePath } from "@/features/wiki/wiki-links";
import { useRouter } from "@/i18n/navigation";

import { WikiPageStore } from "./wiki-page.store";

const WikiPageStoreContext = createContext<WikiPageStore | null>(null);

export function WikiRouteScope({ children }: { children?: ReactNode }) {
  const root = useRootStore();
  const [wikiPageStore] = useState(() => new WikiPageStore(root, null));
  const router = useRouter();
  const [, startNavigation] = useTransition();
  useNavigationGuard(wikiPageStore);
  useLayoutEffect(
    () =>
      wikiPageStore.attachOnChanged((pageId) => {
        const refresh = () => {
          router.replace(pageId ? wikiPagePath(pageId) : "/wiki");
          router.refresh();
        };
        if (pageId) refresh();
        else startNavigation(refresh);
      }),
    [router, wikiPageStore],
  );
  useEffect(() => () => wikiPageStore.releaseView(), [wikiPageStore]);
  return <WikiPageStoreContext.Provider value={wikiPageStore}>{children}</WikiPageStoreContext.Provider>;
}

export function useWikiPageStore(): WikiPageStore {
  const wikiPageStore = useContext(WikiPageStoreContext);

  if (!wikiPageStore) throw new Error("useWikiPageStore must be used within a WikiRouteScope");

  return wikiPageStore;
}
