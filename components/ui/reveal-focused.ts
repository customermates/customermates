import type { FocusEvent } from "react";

export function revealFocusedSideways({ currentTarget: frame, target }: FocusEvent<HTMLElement>) {
  if (target === frame || !frame.contains(target)) return;
  if (!target.matches(":focus-visible") || target.matches(":active")) return;

  const cell = target.closest("td, th");
  if (cell && getComputedStyle(cell).position === "sticky") return;

  const { scrollPaddingLeft, scrollPaddingRight } = getComputedStyle(frame);
  const edge = frame.getBoundingClientRect().left + frame.clientLeft;
  const start = edge + (Number.parseFloat(scrollPaddingLeft) || 0);
  const end = edge + frame.clientWidth - (Number.parseFloat(scrollPaddingRight) || 0);
  const { left, right, width } = target.getBoundingClientRect();

  if (left < start || width > end - start) frame.scrollLeft += left - start;
  else if (right > end) frame.scrollLeft += right - end;
}
