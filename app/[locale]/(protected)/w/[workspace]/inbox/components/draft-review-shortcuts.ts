import { isTypingTarget } from "@/components/keyboard/key-matching";
import { isShortcutPress } from "@/components/keyboard/shortcut-registry";

const OPEN_DIALOG_SELECTOR = '[role="dialog"]:not([data-agent-surface]):not([data-state="closed"])';
const OPEN_LAYER_SELECTOR = '[role="alertdialog"]:not([data-state="closed"]),[role="menu"]:not([data-state="closed"])';
const DRAFT_REVIEW_SELECTOR = "[data-draft-review]";

function reachesDeck(event: KeyboardEvent, root: Document): boolean {
  if (event.defaultPrevented || event.repeat || event.isComposing) return false;
  if (isTypingTarget(event.target)) return false;

  const surface = root.querySelector(DRAFT_REVIEW_SELECTOR)?.closest('[role="dialog"]');
  if (!surface) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (target && target !== root.body && !surface.contains(target)) return false;
  if (root.querySelector(OPEN_LAYER_SELECTOR)) return false;

  return [...root.querySelectorAll(OPEN_DIALOG_SELECTOR)].every((dialog) => dialog === surface);
}

export function draftDecision(event: KeyboardEvent, root: Document = document): "send" | "keep" | "edit" | null {
  if (!reachesDeck(event, root)) return null;
  if (isShortcutPress(event, "save")) return "send";
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null;
  if (event.key === "ArrowLeft") return "keep";
  return event.key.toLowerCase() === "e" ? "edit" : null;
}
