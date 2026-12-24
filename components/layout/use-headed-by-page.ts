import { useEffect } from "react";

import { useRootStore } from "@/core/stores/root-store.provider";

export function useHeadedByPage() {
  const { layoutStore } = useRootStore();

  useEffect(() => {
    layoutStore.setHeadedByPage(true);
    return () => layoutStore.setHeadedByPage(false);
  }, [layoutStore]);
}
