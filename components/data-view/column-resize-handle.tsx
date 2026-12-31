"use client";

import type { FocusEvent, KeyboardEvent, PointerEvent } from "react";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isResizeDoubleTap, roundResizeSize } from "@/components/shared/resize-interaction";
import { cn } from "@/core/utils/cn";

import {
  beginColumnResize,
  keyboardColumnWidth,
  MIN_COLUMN_WIDTH,
  shouldCommitColumnResize,
  updateColumnResize,
  type ColumnResizeSession,
  type LiveColumnWidth,
} from "./data-table-resize";

type Props = {
  columnId: string;
  label: string;
  measure: (handle: HTMLElement) => number | undefined;
  liveWidth?: number;
  changing: boolean;
  className?: string;
  onLiveWidth: (live: LiveColumnWidth | undefined) => void;
  onCommit: (width: number) => void;
  onReset: () => void;
  onChangeEnd: (returnFocus: boolean) => void;
};

export function ColumnResizeHandle({
  columnId,
  label,
  measure,
  liveWidth,
  changing,
  className,
  onLiveWidth,
  onCommit,
  onReset,
  onChangeEnd,
}: Props) {
  const t = useTranslations();
  const handleRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<{ handle: HTMLElement; session: ColumnResizeSession }>(undefined);
  const lastTouchTapRef = useRef<number>(undefined);
  const detachRef = useRef<() => void>(undefined);
  const keyboardStartRef = useRef<number>(undefined);
  const [hinted, setHinted] = useState(false);

  const cancel = useCallback(() => {
    const active = activeRef.current;
    detachRef.current?.();
    detachRef.current = undefined;
    if (!active) return;
    activeRef.current = undefined;
    onLiveWidth(undefined);
    if (active.handle.hasPointerCapture(active.session.pointerId))
      active.handle.releasePointerCapture(active.session.pointerId);
  }, [onLiveWidth]);

  useEffect(() => () => detachRef.current?.(), []);

  const shownWidth = changing && liveWidth !== undefined ? Math.round(liveWidth) : undefined;
  const takesKeys = shownWidth !== undefined;

  useEffect(() => {
    const renderedWidth = changing && handleRef.current ? measure(handleRef.current) : undefined;
    if (renderedWidth === undefined) return;
    const width = roundResizeSize(renderedWidth);
    keyboardStartRef.current = width;
    onLiveWidth({ columnId, currentWidth: width });
  }, [changing]);

  useEffect(() => {
    if (takesKeys) handleRef.current?.focus({ preventScroll: true });
  }, [takesKeys]);

  useEffect(() => {
    if (takesKeys) handleRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [takesKeys, shownWidth]);

  function endKeyboardChange(keep: boolean, returnFocus: boolean) {
    const start = keyboardStartRef.current;
    if (start === undefined) return;
    keyboardStartRef.current = undefined;
    onLiveWidth(undefined);
    if (keep && liveWidth !== undefined && liveWidth !== start) onCommit(liveWidth);
    onChangeEnd(returnFocus);
  }

  function attachCancelListeners() {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") cancel();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("resize", cancel);
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("visibilitychange", onVisibilityChange);
    detachRef.current = () => {
      window.removeEventListener("blur", cancel);
      window.removeEventListener("resize", cancel);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    cancel();
    const renderedWidth = measure(event.currentTarget);
    if (renderedWidth === undefined) return;

    event.stopPropagation();
    endKeyboardChange(false, false);
    const session = beginColumnResize({
      columnId,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      clientX: event.clientX,
      renderedWidth,
    });
    activeRef.current = { handle: event.currentTarget, session };
    attachCancelListeners();
    onLiveWidth(session);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const active = activeRef.current;
    if (!active || active.session.pointerId !== event.pointerId) return;

    event.preventDefault();
    active.session = updateColumnResize(active.session, event.clientX);
    onLiveWidth(active.session);
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const active = activeRef.current;
    if (!active || active.session.pointerId !== event.pointerId) return;

    event.stopPropagation();
    const session = updateColumnResize(active.session, event.clientX);
    cancel();

    if (shouldCommitColumnResize(session)) {
      lastTouchTapRef.current = undefined;
      onCommit(session.currentWidth);
      return;
    }

    if (session.pointerType !== "touch" || session.hasMoved) return;
    if (isResizeDoubleTap(lastTouchTapRef.current, event.timeStamp)) {
      lastTouchTapRef.current = undefined;
      onReset();
      return;
    }
    lastTouchTapRef.current = event.timeStamp;
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!changing || liveWidth === undefined) return;
    const ends = event.key === "Enter" || event.key === "Escape";
    const width = keyboardColumnWidth(liveWidth, event.key, event.shiftKey);
    if (!ends && width === undefined) return;

    event.preventDefault();
    event.stopPropagation();
    if (ends) endKeyboardChange(event.key === "Enter", true);
    else if (width !== undefined) onLiveWidth({ columnId, currentWidth: width });
  }

  function onBlur(event: FocusEvent<HTMLDivElement>) {
    if (event.relatedTarget || document.hasFocus()) endKeyboardChange(false, false);
  }

  const separator =
    shownWidth === undefined
      ? ({ "aria-hidden": true } as const)
      : ({
          "aria-keyshortcuts": "ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight Home Enter Escape",
          "aria-label": label,
          "aria-orientation": "vertical",
          "aria-valuemax": Math.max(shownWidth, window.innerWidth),
          "aria-valuemin": MIN_COLUMN_WIDTH,
          "aria-valuenow": shownWidth,
          "aria-valuetext": t("DataView.columnWidth", { width: shownWidth }),
          "data-local-escape": "",
        } as const);

  return (
    <Tooltip delayDuration={500} open={takesKeys || hinted} onOpenChange={setHinted}>
      <TooltipTrigger asChild>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- an adjustable WAI-ARIA separator handles pointer and keyboard input */}
        <div
          ref={handleRef}
          className={cn(
            "group/resize-handle absolute inset-y-0 right-0 z-10 flex w-3 translate-x-1/2 cursor-col-resize touch-none select-none justify-center opacity-0 outline-none group-hover/resize-header:opacity-100 data-[state=changing]:opacity-100 data-[state=resizing]:opacity-100 any-pointer-coarse:w-6 any-pointer-coarse:opacity-100",
            className,
          )}
          data-slot="column-resize-handle"
          data-state={changing ? "changing" : liveWidth !== undefined ? "resizing" : undefined}
          role="separator"
          tabIndex={changing ? -1 : undefined}
          onBlur={onBlur}
          onContextMenu={(event) => {
            if (!changing && !activeRef.current) return;
            event.preventDefault();
            event.stopPropagation();
          }}
          onDoubleClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onReset();
          }}
          onKeyDown={onKeyDown}
          onLostPointerCapture={cancel}
          onPointerCancel={cancel}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          {...separator}
        >
          <span
            aria-hidden="true"
            className="w-0.5 rounded-full bg-foreground/45 transition-colors group-hover/resize-handle:bg-foreground/70 group-data-[state=changing]/resize-handle:bg-foreground group-data-[state=resizing]/resize-handle:bg-foreground/70 forced-colors:group-data-[state=changing]/resize-handle:bg-[Highlight]"
            data-slot="column-resize-indicator"
          />
        </div>
      </TooltipTrigger>

      {shownWidth === undefined ? (
        <TooltipContent>{t("DataView.resizeHint")}</TooltipContent>
      ) : (
        <TooltipContent
          aria-label={t("DataView.changeWidthHint")}
          className="max-w-(--radix-tooltip-content-available-width)"
          side="bottom"
        >
          <span className="mr-3 font-semibold tabular-nums">{t("DataView.columnWidth", { width: shownWidth })}</span>

          {t("DataView.changeWidthHint")}
        </TooltipContent>
      )}
    </Tooltip>
  );
}
