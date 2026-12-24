export function focusLost() {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
}

export function lateFocus() {
  const before = document.activeElement;
  return (target: () => HTMLElement | null | undefined, options?: FocusOptions) => {
    requestAnimationFrame(() => {
      if (focusLost() || document.activeElement === before) target()?.focus(options);
    });
  };
}
