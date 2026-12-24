export function focusLost(target?: Element | null) {
  const active = document.activeElement;
  if (!active?.isConnected || active === document.body) return true;
  return active.matches("[data-overlay-surface]") && active.contains(target ?? null);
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
