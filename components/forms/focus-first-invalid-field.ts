import { isTypingTarget } from "@/components/keyboard/key-matching";

const INVALID_FIELD = '[aria-invalid="true"], [data-invalid="true"]';
const FOCUSABLE = "input, select, textarea, button, [tabindex]";

function writesOutside(container: Element) {
  const active = document.activeElement;
  return isTypingTarget(active) && !container.contains(active);
}

export function focusFirstInvalidField(container: Element | null) {
  if (!container) return;
  requestAnimationFrame(() => {
    const invalid = container.querySelector<HTMLElement>(INVALID_FIELD);
    if (!invalid) return;
    const target = invalid.matches(FOCUSABLE) ? invalid : invalid.querySelector<HTMLElement>(FOCUSABLE);
    if (!writesOutside(container)) (target ?? invalid).focus();
    (target ?? invalid).scrollIntoView({ block: "nearest" });
  });
}
