"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { FOCUS_GROUP_CLASS } from "@/components/ui/focus-line";
import { runUserAction } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";
import { whenPageRests } from "@/core/utils/when-page-rests";

import { HOMEPAGE_MOTION_VISIBILITY_AMOUNT } from "./homepage-motion";

type Props = {
  ariaLabel: string;
  className?: string;
  playLabel: string;
  durationLabel?: string;
  poster?: string;
  src: string;
};

const AUTOPLAY_VISIBILITY_THRESHOLD = HOMEPAGE_MOTION_VISIBILITY_AMOUNT;

export function HomepageViewportVideo({ ariaLabel, className, durationLabel, playLabel, poster, src }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const playRef = useRef<HTMLButtonElement>(null);
  const isMeaningfullyVisibleRef = useRef(false);
  const automaticPlaybackRef = useRef(false);
  const resumeWhenVisibleRef = useRef(false);
  const userPausedRef = useRef(false);
  const userUnmutedRef = useRef(false);
  const programmaticActionRef = useRef<"pause" | "play" | null>(null);
  const [hasFrame, setHasFrame] = useState(false);

  useEffect(() => {
    const video = videoRef.current;

    if (!video || typeof IntersectionObserver === "undefined") return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    let pageSettled = false;

    const canStartAutomatically = () =>
      pageSettled &&
      !saveData &&
      isMeaningfullyVisibleRef.current &&
      document.visibilityState === "visible" &&
      !reducedMotion.matches &&
      !userPausedRef.current &&
      !userUnmutedRef.current &&
      video.muted &&
      !video.ended;

    const startAutomatically = () => {
      if (!canStartAutomatically() || (!resumeWhenVisibleRef.current && video.currentTime > 0)) return;

      programmaticActionRef.current = "play";
      void video.play().catch(() => {
        programmaticActionRef.current = null;
        automaticPlaybackRef.current = false;
      });
    };

    const pauseOutsideView = () => {
      if (video.paused) return;

      resumeWhenVisibleRef.current =
        automaticPlaybackRef.current && !userPausedRef.current && !userUnmutedRef.current && video.muted;
      programmaticActionRef.current = "pause";
      video.pause();
    };

    const updatePlaybackForVisibility = () => {
      if (isMeaningfullyVisibleRef.current && document.visibilityState === "visible") {
        startAutomatically();
        return;
      }

      pauseOutsideView();
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        isMeaningfullyVisibleRef.current = Boolean(
          entry?.isIntersecting && entry.intersectionRatio >= AUTOPLAY_VISIBILITY_THRESHOLD,
        );
        updatePlaybackForVisibility();
      },
      { threshold: [0, AUTOPLAY_VISIBILITY_THRESHOLD, 1] },
    );

    const handleReducedMotionChange = () => {
      if (reducedMotion.matches && automaticPlaybackRef.current) {
        resumeWhenVisibleRef.current = false;
        pauseOutsideView();
        return;
      }

      updatePlaybackForVisibility();
    };

    const cancelSettle = whenPageRests(() => {
      pageSettled = true;
      updatePlaybackForVisibility();
    });

    observer.observe(video);
    document.addEventListener("visibilitychange", updatePlaybackForVisibility);
    reducedMotion.addEventListener("change", handleReducedMotionChange);

    return () => {
      cancelSettle();
      observer.disconnect();
      document.removeEventListener("visibilitychange", updatePlaybackForVisibility);
      reducedMotion.removeEventListener("change", handleReducedMotionChange);
    };
  }, []);

  function showFilm() {
    const isReached = playRef.current?.matches(":focus");
    flushSync(() => setHasFrame(true));
    if (isReached) videoRef.current?.focus({ preventScroll: true });
  }

  return (
    <>
      <video
        ref={videoRef}
        muted
        playsInline
        aria-hidden={!hasFrame}
        aria-label={ariaLabel}
        className={cn(className, "transition-opacity duration-500", hasFrame ? "opacity-100" : "opacity-0")}
        controls={hasFrame}
        data-autoplay-when-visible="35-percent"
        data-film-ready={hasFrame ? "" : undefined}
        poster={poster}
        preload="none"
        src={src}
        onEnded={() => {
          automaticPlaybackRef.current = false;
          resumeWhenVisibleRef.current = false;
        }}
        onLoadedData={showFilm}
        onPause={() => {
          if (programmaticActionRef.current === "pause") {
            programmaticActionRef.current = null;
            return;
          }

          userPausedRef.current = true;
          automaticPlaybackRef.current = false;
          resumeWhenVisibleRef.current = false;
        }}
        onPlay={() => {
          if (programmaticActionRef.current === "play") {
            programmaticActionRef.current = null;
            automaticPlaybackRef.current = true;
            userPausedRef.current = false;
            return;
          }

          automaticPlaybackRef.current = false;
          userPausedRef.current = false;
          resumeWhenVisibleRef.current = false;
        }}
        onPlaying={showFilm}
        onVolumeChange={(event) => {
          if (!event.currentTarget.muted) {
            userUnmutedRef.current = true;
            automaticPlaybackRef.current = false;
            resumeWhenVisibleRef.current = false;
          }
        }}
      />

      {hasFrame ? null : (
        <button
          ref={playRef}
          aria-label={playLabel}
          className="group absolute inset-0 flex items-center justify-center outline-none bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.10),transparent_60%)] p-4 dark:bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.35),transparent_60%)]"
          data-film-play=""
          type="button"
          onClick={() => {
            const video = videoRef.current;
            if (!video) return;
            video.muted = false;
            runUserAction(() => video.play());
          }}
        >
          <span
            className={cn(
              "flex items-center gap-3 rounded-full bg-[linear-gradient(180deg,rgba(255,255,255,0.92),rgba(255,255,255,0.78))] py-2 pr-5 pl-2 text-base font-semibold tracking-[-0.01em] text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_0_0_1px_rgba(0,0,0,0.06),0_2px_4px_rgba(0,0,0,0.06),0_12px_32px_rgba(0,0,0,0.16),0_32px_64px_rgba(0,0,0,0.10)] backdrop-blur-xl backdrop-saturate-150 transition-transform group-hover:scale-[1.03] dark:bg-[linear-gradient(180deg,rgba(255,255,255,0.16),rgba(255,255,255,0.06))] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_0_1px_rgba(255,255,255,0.12),0_2px_4px_rgba(0,0,0,0.06),0_12px_32px_rgba(0,0,0,0.5),0_32px_64px_rgba(0,0,0,0.35)] sm:py-2 sm:pr-6 sm:text-lg",
              FOCUS_GROUP_CLASS,
            )}
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-foreground text-background sm:size-11">
              <svg aria-hidden className="ml-0.5 size-4 sm:size-5" fill="currentColor" viewBox="0 0 16 16">
                <path d="M4 2.5v11a.5.5 0 0 0 .76.43l9-5.5a.5.5 0 0 0 0-.86l-9-5.5A.5.5 0 0 0 4 2.5Z" />
              </svg>
            </span>

            <span>
              {playLabel}

              {durationLabel ? <span className="font-normal text-foreground/55"> · {durationLabel}</span> : null}
            </span>
          </span>
        </button>
      )}
    </>
  );
}
