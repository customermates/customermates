"use client";

import { useEffect } from "react";

import { TITLE_SUFFIX } from "@/core/config/brand";
import { openedTitle } from "@/core/navigation/opened-title";

export function useOpenedTitle(opened: string, page: string) {
  useEffect(() => {
    document.title = `${openedTitle(opened, page)}${TITLE_SUFFIX}`;
  }, [opened, page]);
}
