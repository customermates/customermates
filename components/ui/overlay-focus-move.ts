import { focusLost } from "./late-focus";

function holdFocusBack(event: FocusEvent) {
  const surface = event.currentTarget;
  const next = event.relatedTarget;
  if (!(surface instanceof HTMLElement) || !(next instanceof Node) || !surface.contains(next)) return;

  let askedMeanwhile = false;
  surface.focus = () => {
    askedMeanwhile = true;
  };
  setTimeout(() => {
    Reflect.deleteProperty(surface, "focus");
    if (askedMeanwhile && focusLost(surface)) surface.focus({ preventScroll: true });
  });
}

export function letFocusMoveOn(surface: HTMLElement | null) {
  surface?.addEventListener("blur", holdFocusBack, true);
}
