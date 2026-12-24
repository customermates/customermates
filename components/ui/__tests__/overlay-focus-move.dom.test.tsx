import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

import { AlertDialog, AlertDialogContent, AlertDialogTitle } from "../alert-dialog";
import { Dialog, DialogContent, DialogTitle } from "../dialog";
import { Drawer, DrawerContent, DrawerTitle } from "../drawer";
import { lateFocus } from "../late-focus";
import { Sheet, SheetContent, SheetTitle } from "../sheet";

const SURFACES: Record<string, (children: ReactNode) => ReactNode> = {
  "alert dialog": (children) => (
    <AlertDialog open>
      <AlertDialogContent aria-describedby={undefined}>
        <AlertDialogTitle>Title</AlertDialogTitle>

        {children}
      </AlertDialogContent>
    </AlertDialog>
  ),
  dialog: (children) => (
    <Dialog open>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Title</DialogTitle>

        {children}
      </DialogContent>
    </Dialog>
  ),
  drawer: (children) => (
    <Drawer open>
      <DrawerContent aria-describedby={undefined}>
        <DrawerTitle>Title</DrawerTitle>

        {children}
      </DrawerContent>
    </Drawer>
  ),
  sheet: (children) => (
    <Sheet open>
      <SheetContent aria-describedby={undefined}>
        <SheetTitle>Title</SheetTitle>

        {children}
      </SheetContent>
    </Sheet>
  ),
};

let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function element(id: string) {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Expected #${id} on the page`);
  return found;
}

const surface = () => document.querySelector<HTMLElement>("[data-overlay-surface]");
const nextTask = () => new Promise((resolve) => setTimeout(resolve));
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

function NoteFor({ next }: { next: ReactNode }) {
  const [left, setLeft] = useState(false);
  return (
    <>
      <input id="first" onBlur={() => setLeft(true)} />

      {!left && <p>Shown while the first field has the focus</p>}

      {next}
    </>
  );
}

function NextGoesToo() {
  const [left, setLeft] = useState(false);
  return (
    <>
      <input id="first" onBlur={() => setLeft(true)} />

      {!left && <button id="next">Shown while the first field has the focus</button>}
    </>
  );
}

function NameField() {
  const [editing, setEditing] = useState(true);
  if (!editing) return <button id="name">Name</button>;
  return (
    <input
      id="first"
      onKeyDown={() => {
        const moveFocus = lateFocus();
        setEditing(false);
        moveFocus(() => document.getElementById("name"));
      }}
    />
  );
}

async function moveOnLikeABrowser(from: HTMLElement, to: HTMLElement) {
  const nameTheNext = (event: Event) => Object.defineProperty(event, "relatedTarget", { value: to });
  window.addEventListener("blur", nameTheNext, { capture: true, once: true });
  window.addEventListener("focusout", nameTheNext, { capture: true, once: true });
  act(() => from.blur());
  await Promise.resolve();
  if (document.activeElement === document.body && to.isConnected) to.focus();
}

describe("the focus inside an overlay", () => {
  it.each(Object.keys(SURFACES))("arrives in the next field of a %s while a note disappears", async (kind) => {
    act(() => root.render(SURFACES[kind](<NoteFor next={<input id="next" />} />)));
    const [first, next] = [element("first"), element("next")];
    first.focus();

    await moveOnLikeABrowser(first, next);

    expect(document.activeElement).toBe(next);
    await nextTask();
    expect(document.activeElement).toBe(next);
  });

  it("stays in the overlay when the next element has disappeared, too", async () => {
    act(() => root.render(SURFACES.sheet(<NextGoesToo />)));
    const [first, next] = [element("first"), element("next")];
    first.focus();

    await moveOnLikeABrowser(first, next);
    await nextTask();

    expect(document.activeElement).toBe(surface());
  });

  it("can be given to the overlay itself again afterwards", async () => {
    act(() => root.render(SURFACES.sheet(<NoteFor next={<input id="next" />} />)));
    element("first").focus();
    await moveOnLikeABrowser(element("first"), element("next"));
    await nextTask();

    surface()?.focus();

    expect(document.activeElement).toBe(surface());
  });

  it("goes on to its place after the overlay has caught it", async () => {
    act(() => root.render(SURFACES.sheet(<NameField />)));
    element("first").focus();

    act(() => {
      element("first").dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
    });
    await Promise.resolve();
    expect(document.activeElement).toBe(surface());
    await nextFrame();

    expect(document.activeElement).toBe(element("name"));
  });
});
