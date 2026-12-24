"use client";

import { useEffect, useRef } from "react";

import { reportApplicationError } from "@/core/errors/report-application-error";
import { whenPageRests } from "@/core/utils/when-page-rests";

export function HomepageHeroParticles({ className, mark = true }: { className?: string; mark?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let stop: (() => void) | undefined;
    const cancelStart = whenPageRests(() => {
      void import("./homepage-hero-particles-engine")
        .then(({ startHeroParticles }) => {
          if (!cancelled) stop = startHeroParticles(canvas);
        })
        .catch(reportApplicationError);
    });

    return () => {
      cancelled = true;
      cancelStart();
      stop?.();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={className}
      data-homepage-hero-particles=""
      data-particle-mark={mark ? undefined : "off"}
    />
  );
}
