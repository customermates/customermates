"use client";

import { useRef } from "react";

type DeferredAction = { run: () => void; keepFocus: boolean };

export function useAfterOverlayClose() {
  const pending = useRef<DeferredAction | null>(null);

  const defer = (run: () => void, { keepFocus = true }: { keepFocus?: boolean } = {}) => {
    pending.current = { run, keepFocus };
  };

  const onCloseAutoFocus = (event: Event) => {
    const action = pending.current;
    if (!action) return;
    pending.current = null;
    if (action.keepFocus) event.preventDefault();
    action.run();
  };

  return { defer, onCloseAutoFocus };
}
