"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

export function useImportRequest(canImport: boolean, openImport: () => void) {
  const searchParams = useSearchParams();
  const requested = searchParams.get("import") === "true";
  const consumed = useRef(false);

  useEffect(() => {
    if (!requested) {
      consumed.current = false;
      return;
    }
    if (consumed.current) return;
    const frame = window.requestAnimationFrame(() => {
      consumed.current = true;
      if (canImport) openImport();
      const params = new URLSearchParams(window.location.search);
      params.delete("import");
      const query = params.toString();
      const path = window.location.pathname;
      window.history.replaceState(null, "", query ? `${path}?${query}` : path);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [canImport, openImport, requested]);
}
