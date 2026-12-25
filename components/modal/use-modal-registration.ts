"use client";

import { useEffect } from "react";

import type { BaseModalStore } from "@/core/base/base-modal.store";

export function useModalRegistration(store: BaseModalStore): void {
  useEffect(() => {
    const { rootStore } = store;
    rootStore.registerModalStore(store);
    return () => rootStore.unregisterModalStore(store);
  }, [store]);
}
