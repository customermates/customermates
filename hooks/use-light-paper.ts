"use client";

import { useEffect } from "react";

export const LIGHT_PAPER_ATTRIBUTE = "data-light-paper";

export function useLightPaper(prints: boolean) {
  useEffect(() => {
    if (!prints) return;
    const root = document.documentElement;
    let screenScheme: string | null = null;
    const lighten = () => {
      if (!root.classList.contains("dark")) return;
      screenScheme = root.style.colorScheme;
      root.setAttribute(LIGHT_PAPER_ATTRIBUTE, "");
      root.classList.remove("dark");
      root.style.colorScheme = "light";
    };
    const restore = () => {
      if (screenScheme === null) return;
      root.classList.add("dark");
      root.style.colorScheme = screenScheme;
      root.removeAttribute(LIGHT_PAPER_ATTRIBUTE);
      screenScheme = null;
    };
    window.addEventListener("beforeprint", lighten);
    window.addEventListener("afterprint", restore);
    return () => {
      restore();
      window.removeEventListener("beforeprint", lighten);
      window.removeEventListener("afterprint", restore);
    };
  }, [prints]);
}
