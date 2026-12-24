import { useEffect, useRef } from "react";

export function useHeadingFocus({ title, arrivesByItself = false }: { title: string; arrivesByItself?: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousTitle = useRef(title);

  useEffect(() => {
    if (previousTitle.current === title) return;
    previousTitle.current = title;
    const focusLost = !document.activeElement || document.activeElement === document.body;
    if (arrivesByItself && !focusLost) return;
    headingRef.current?.focus();
  }, [arrivesByItself, title]);

  return headingRef;
}
