export function focusSettingsPanelRow(panelId: string, rowSelector: string, index: number): boolean {
  const panel = document.getElementById(panelId);
  const left = Array.from(panel?.querySelectorAll<HTMLElement>(`${rowSelector} button`) ?? []);
  const next =
    left[Math.min(index, left.length - 1)] ??
    panel?.querySelector<HTMLElement>("[data-settings-panel-add] button") ??
    null;
  next?.focus({ preventScroll: true });
  return next !== null && next === document.activeElement;
}
