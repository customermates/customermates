"use client";

import { useEffect } from "react";

import { useRootStore } from "@/core/stores/root-store.provider";

export function useTabReturn(onReturn: () => void) {
  const { navigationGuard } = useRootStore();

  useEffect(() => {
    let active = true;
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      navigationGuard.requestRouteRefreshWhenSafe(() => {
        if (active && document.visibilityState === "visible") onReturn();
      });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [navigationGuard, onReturn]);
}
