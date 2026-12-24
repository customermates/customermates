"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";

import { useRouter } from "@/i18n/navigation";

import { useTabReturn } from "./use-tab-return";

export function useRefreshOnTabReturn() {
  const router = useRouter();
  const [refreshPending, startRefresh] = useTransition();
  const refreshInFlight = useRef(false);

  useEffect(() => {
    refreshInFlight.current = refreshPending;
  }, [refreshPending]);

  const refreshRoute = useCallback(() => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    startRefresh(() => router.refresh());
  }, [router, startRefresh]);
  useTabReturn(refreshRoute);
}
