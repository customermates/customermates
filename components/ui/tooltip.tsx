"use client";

import * as React from "react";
import { Tooltip as TooltipPrimitive } from "radix-ui";

import { cn } from "@/core/utils/cn";
import { useOverlayCollisionPadding } from "./overlay-collision";

const eventsClaimedByTooltip = new WeakSet<Event>();

function px(value: string) {
  return Number.parseFloat(value) || 0;
}

export function fitWrappedTooltip(content: HTMLElement, text: HTMLElement) {
  content.style.width = "";
  const style = getComputedStyle(content);
  const shown = content.getBoundingClientRect();
  const layoutWidth = px(style.width) || shown.width;
  const zoom = shown.width / layoutWidth || 1;
  const lineHeight = px(style.lineHeight) || px(style.fontSize) * 1.5;
  const inner =
    shown.height / zoom -
    px(style.paddingTop) -
    px(style.paddingBottom) -
    px(style.borderTopWidth) -
    px(style.borderBottomWidth);
  if (!lineHeight || inner <= lineHeight * 1.5) return;
  const range = document.createRange();
  range.selectNodeContents(text);
  if (typeof range.getClientRects !== "function") return;
  const lines = new Map<number, { left: number; right: number }>();
  for (const rect of Array.from(range.getClientRects())) {
    if (!rect.width) continue;
    const key = Math.round(rect.top);
    const line = lines.get(key);
    lines.set(key, {
      left: Math.min(line?.left ?? rect.left, rect.left),
      right: Math.max(line?.right ?? rect.right, rect.right),
    });
  }
  if (lines.size < 2) return;
  const longest = Math.max(...Array.from(lines.values(), (line) => line.right - line.left)) / zoom;
  const frame = px(style.paddingLeft) + px(style.paddingRight) + px(style.borderLeftWidth) + px(style.borderRightWidth);
  const width = Math.ceil(longest + frame) + 1;
  if (width < layoutWidth) content.style.width = `${width}px`;
}

type Pointer = { x: number; y: number; atRest: boolean };

const TooltipProviderContext = React.createContext<React.RefObject<Pointer> | null>(null);

function usePointer() {
  const pointer = React.useRef<Pointer>({ x: Number.NaN, y: Number.NaN, atRest: false });
  React.useEffect(() => {
    const track = ({ clientX: x, clientY: y }: PointerEvent) => {
      pointer.current = { x, y, atRest: x === pointer.current.x && y === pointer.current.y };
    };
    window.addEventListener("pointermove", track, { capture: true, passive: true });
    return () => window.removeEventListener("pointermove", track, { capture: true });
  }, []);
  return pointer;
}

function TooltipProvider({ delayDuration = 0, ...props }: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  const pointer = usePointer();
  return (
    <TooltipProviderContext.Provider value={pointer}>
      <TooltipPrimitive.Provider
        disableHoverableContent
        data-slot="tooltip-provider"
        delayDuration={delayDuration}
        {...props}
      />
    </TooltipProviderContext.Provider>
  );
}

const QUIET_FRAMES_AFTER_FOCUS = 3;

function whenScrollHasSettled(control: Element, onSettled: () => void) {
  let quietFrames = 0;
  let frame = requestAnimationFrame(countFrame);
  function countFrame() {
    quietFrames += 1;
    if (quietFrames < QUIET_FRAMES_AFTER_FOCUS) frame = requestAnimationFrame(countFrame);
    else onSettled();
  }
  function startAgain({ target }: Event) {
    if (target instanceof Node && target.contains(control)) quietFrames = 0;
  }
  window.addEventListener("scroll", startAgain, { capture: true });
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", startAgain, { capture: true });
  };
}

const TooltipRootContext = React.createContext({
  hasContent: false,
  isScrollingToFocus: false,
  waitForFocusScroll: (_control: Element) => {},
});

function Tooltip({ children, ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const hasContent = React.Children.toArray(children).some(
    (child) => React.isValidElement(child) && child.type === TooltipContent,
  );
  const [focusedControl, setFocusedControl] = React.useState<Element | null>(null);
  React.useEffect(() => {
    if (focusedControl) return whenScrollHasSettled(focusedControl, () => setFocusedControl(null));
  }, [focusedControl]);
  const isScrollingToFocus = focusedControl !== null;
  const context = React.useMemo(
    () => ({ hasContent, isScrollingToFocus, waitForFocusScroll: setFocusedControl }),
    [hasContent, isScrollingToFocus],
  );
  const root = (
    <TooltipRootContext.Provider value={context}>
      <TooltipPrimitive.Root data-slot="tooltip" {...props}>
        {children}
      </TooltipPrimitive.Root>
    </TooltipRootContext.Provider>
  );
  return React.useContext(TooltipProviderContext) ? root : <TooltipProvider>{root}</TooltipProvider>;
}

function TooltipTrigger({ onFocus, onPointerMove, ...props }: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  const { hasContent, waitForFocusScroll } = React.useContext(TooltipRootContext);
  const pointer = React.useContext(TooltipProviderContext);
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      onFocus={(event) => {
        if (!event.target.matches(":focus-visible") || eventsClaimedByTooltip.has(event.nativeEvent))
          event.preventDefault();
        else if (hasContent) waitForFocusScroll(event.currentTarget);
        if (hasContent) eventsClaimedByTooltip.add(event.nativeEvent);
        onFocus?.(event);
      }}
      onPointerMove={(event) => {
        if (pointer?.current.atRest || eventsClaimedByTooltip.has(event.nativeEvent)) event.preventDefault();
        if (hasContent) eventsClaimedByTooltip.add(event.nativeEvent);
        onPointerMove?.(event);
      }}
      {...props}
    />
  );
}

function TooltipText({ children }: { children: React.ReactNode }) {
  const textRef = React.useRef<HTMLSpanElement>(null);
  React.useLayoutEffect(() => {
    const text = textRef.current;
    const content = text?.parentElement;
    if (!text || !content || content.role === "tooltip") return;
    const observer = new ResizeObserver(() => fitWrappedTooltip(content, text));
    observer.observe(content);
    return () => observer.disconnect();
  }, [children]);
  return (
    <span ref={textRef} className="contents" data-tooltip-text="">
      {children}
    </span>
  );
}

function TooltipContent({
  className,
  sideOffset = 0,
  collisionPadding: ownPadding,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const collisionPadding = useOverlayCollisionPadding(ownPadding);
  const { isScrollingToFocus } = React.useContext(TooltipRootContext);
  if (isScrollingToFocus) return null;
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        className={cn(
          "pointer-events-none z-50 w-fit max-w-[min(20rem,var(--radix-tooltip-content-available-width))] origin-(--radix-tooltip-content-transform-origin) animate-in rounded-md border border-border bg-tooltip px-2.5 py-1.5 text-xs text-balance break-words text-tooltip-foreground shadow-md fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 motion-reduce:animate-none",
          className,
        )}
        collisionPadding={collisionPadding}
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        {...props}
      >
        <TooltipText>{children}</TooltipText>

        <TooltipPrimitive.Arrow className="z-50 size-2 translate-y-[calc(-50%_-_2px)] rotate-45 bg-tooltip fill-tooltip" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
