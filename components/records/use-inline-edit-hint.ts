"use client";

import { useEffect, useState } from "react";

const STORAGE_KEY = "customermates:inline-edit-hint-shown";
const INLINE_EDIT_HINT_LIMIT = 3;

function readCount(): number {
  try {
    return Number(window.localStorage.getItem(STORAGE_KEY) ?? "0") || 0;
  } catch {
    return INLINE_EDIT_HINT_LIMIT;
  }
}

export function useInlineEditHint(enabled: boolean): boolean {
  const [show] = useState(() => enabled && readCount() < INLINE_EDIT_HINT_LIMIT);
  useEffect(() => {
    if (!show) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, String(readCount() + 1));
    } catch {
      return;
    }
  }, [show]);
  return show;
}
