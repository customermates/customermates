import { isTypingTarget } from "@/components/keyboard/key-matching";

const OVERLAY = '[data-overlay-surface], [data-slot="popover-content"]';

export function focusLost(target?: Element | null) {
  const active = document.activeElement;
  if (!active?.isConnected || active === document.body) return true;
  return active.matches(OVERLAY) && active.contains(target ?? null);
}

export function writesElsewhere(container?: Element | null) {
  const active = document.activeElement;
  if (!isTypingTarget(active) || container?.contains(active)) return false;
  return !active?.closest('[data-state="closed"]');
}

export function lateFocus() {
  const before = document.activeElement;
  return (target: () => HTMLElement | null | undefined, options?: FocusOptions) => {
    requestAnimationFrame(() => {
      const next = target();
      if (focusLost(next) || document.activeElement === before) next?.focus(options);
    });
  };
}
