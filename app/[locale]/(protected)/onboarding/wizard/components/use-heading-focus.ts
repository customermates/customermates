import { useEffect, useRef } from "react";

import { focusLost } from "@/components/ui/late-focus";

export function useHeadingFocus({ title, arrivesByItself = false }: { title: string; arrivesByItself?: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousTitle = useRef(title);

  useEffect(() => {
    if (previousTitle.current === title) return;
    previousTitle.current = title;
    if (arrivesByItself && !focusLost()) return;
    headingRef.current?.focus();
  }, [arrivesByItself, title]);

  return headingRef;
}
