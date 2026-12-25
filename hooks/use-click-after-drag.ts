"use client";

import { useState } from "react";

const ONCE = { capture: true, once: true };

export function useClickAfterDrag(clickComesWithinMs: number) {
  const [clicks] = useState(() => {
    let last: { id: string; until: number } | null = null;

    const dropped = (id: string) => {
      last = { id, until: Date.now() + clickComesWithinMs };
    };

    const cancelled = (id: string) => {
      const drag = { id, until: Infinity };
      last = drag;
      const released = () => {
        drag.until = Date.now() + clickComesWithinMs;
      };
      const pressedAgain = () => {
        if (last === drag) last = null;
      };
      window.addEventListener("pointerup", released, ONCE);
      window.addEventListener("pointerdown", pressedAgain, ONCE);
    };

    const endsDrag = (id: string) => last?.id === id && Date.now() < last.until;

    return { dropped, cancelled, endsDrag };
  });

  return clicks;
}
