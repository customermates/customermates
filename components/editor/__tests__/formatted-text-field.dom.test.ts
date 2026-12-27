import type { ComponentProps } from "react";
import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

import { FormattedTextField } from "../formatted-text-field";
import { assistantSurfaceProps } from "@/components/modal/assistant-surface";

const roots = new Set<Root>();

const DOCUMENT = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Read the " },
        { type: "text", text: "brief", marks: [{ type: "link", attrs: { href: "https://example.com/brief" } }] },
        { type: "text", text: " before the call." },
      ],
    },
  ],
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const rects = () => [] as unknown as DOMRectList;
  const rect = () => new DOMRect();
  Object.assign(Range.prototype, { getClientRects: rects, getBoundingClientRect: rect });
  Object.assign(Text.prototype, { getClientRects: rects, getBoundingClientRect: rect });
});

afterEach(() => {
  for (const root of roots) act(() => root.unmount());
  roots.clear();
  document.body.innerHTML = "";
});

async function renderField(
  host: HTMLElement,
  onChange = vi.fn(),
  readOnly = false,
  extra: Partial<ComponentProps<typeof FormattedTextField>> = {},
) {
  const root = createRoot(host);
  roots.add(root);
  await act(async () => {
    root.render(createElement(FormattedTextField, { data: DOCUMENT, label: "Notes", onChange, readOnly, ...extra }));
    await Promise.resolve();
  });
  const field = host.querySelector<HTMLElement>("[data-formatted-text-field]");
  if (!field) throw new Error("Missing formatted text field");
  return field;
}

function area(field: HTMLElement) {
  const element = field.querySelector<HTMLElement>("[data-formatted-text-area]");
  if (!element) throw new Error("Missing formatted text area");
  return element;
}

function editorElement(field: HTMLElement) {
  const element = field.querySelector<HTMLElement>(".ProseMirror");
  if (!element) throw new Error("Missing editor");
  return element;
}

async function dispatch(target: Element, event: Event) {
  await act(async () => {
    target.dispatchEvent(event);
    await Promise.resolve();
  });
}

describe("FormattedTextField", () => {
  it("does not add a collapse action when a short read-only link receives focus", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const field = await renderField(host, vi.fn(), true);
    const link = field.querySelector<HTMLAnchorElement>("a[href='https://example.com/brief']");
    act(() => link?.focus());
    expect(field.textContent).not.toContain("Common.actions.showLess");
  });

  it("starts editing on a plain click but leaves links and text selections alone", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const field = await renderField(host);
    const editor = editorElement(field);
    expect(editor.getAttribute("role")).toBe("textbox");
    expect(editor.getAttribute("aria-readonly")).toBe("true");
    expect(field.querySelector("button[aria-label='RecordModel.editValue']")).not.toBeNull();

    const link = field.querySelector("a[href='https://example.com/brief']");
    if (!link) throw new Error("Missing link");
    const followed = vi.fn((event: Event) => event.preventDefault());
    document.addEventListener("click", followed);
    await dispatch(link, new MouseEvent("click", { bubbles: true, cancelable: true }));
    document.removeEventListener("click", followed);
    expect(followed).toHaveBeenCalledTimes(1);
    expect(field.dataset.state).toBe("display");

    const text = editor.querySelector("p")?.firstChild;
    if (!text) throw new Error("Missing text");
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 4);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    await dispatch(editor.querySelector("p") ?? editor, new MouseEvent("click", { bubbles: true }));
    expect(field.dataset.state).toBe("display");

    window.getSelection()?.removeAllRanges();
    await dispatch(area(field), new MouseEvent("click", { bubbles: true }));
    expect(field.dataset.state).toBe("editing");
    expect(editorElement(field).getAttribute("aria-readonly")).toBe("false");
  });

  it("finishes editing inside a host popover on Escape and outside clicks without closing the host", async () => {
    const popover = document.createElement("div");
    popover.dataset.slot = "popover-content";
    const sibling = document.createElement("button");
    const host = document.createElement("div");
    popover.append(host, sibling);
    document.body.append(popover);
    const onChange = vi.fn();
    const field = await renderField(host, onChange);
    const hostEscape = vi.fn();
    document.addEventListener("keydown", hostEscape, true);

    await dispatch(area(field), new MouseEvent("click", { bubbles: true }));
    expect(field.dataset.state).toBe("editing");
    await dispatch(sibling, new MouseEvent("pointerdown", { bubbles: true }));
    expect(field.dataset.state).toBe("display");

    await dispatch(area(field), new MouseEvent("click", { bubbles: true }));
    const menu = document.createElement("div");
    menu.dataset.editorMenu = "";
    menu.dataset.state = "open";
    document.body.append(menu);
    await dispatch(editorElement(field), new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(field.dataset.state).toBe("editing");
    menu.remove();
    hostEscape.mockClear();

    await dispatch(editorElement(field), new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.removeEventListener("keydown", hostEscape, true);
    expect(field.dataset.state).toBe("display");
    expect(hostEscape).not.toHaveBeenCalled();
    expect(popover.isConnected).toBe(true);
    expect(editorElement(field).textContent).toContain("Read the brief before the call.");
  });

  it("always shows the shared formatting toolbar on an editable field and starts editing from it", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onChange = vi.fn();
    const field = await renderField(host, onChange);
    expect(field.dataset.state).toBe("display");
    const toolbar = field.querySelector<HTMLElement>("[data-formatting-toolbar]");
    expect(toolbar?.getAttribute("aria-label")).toBe("Editor.formatting");
    const labels = Array.from(toolbar?.querySelectorAll("button") ?? []).map((button) =>
      button.getAttribute("aria-label"),
    );
    expect(labels[0]).toBe("Editor.heading");
    expect(labels).toEqual(expect.arrayContaining(["Editor.bold", "Editor.link", "Editor.divider"]));
    expect(field.querySelector("[data-editor-content]")?.className).toContain("min-h-18");

    const heading = toolbar?.querySelector<HTMLElement>("button[aria-label='Editor.heading']");
    if (!heading) throw new Error("Missing heading button");
    for (const level of ["1", "2", "3", "0"]) {
      const mousedown = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 });
      await dispatch(heading, new MouseEvent("pointerdown", { bubbles: true }));
      await dispatch(heading, mousedown);
      expect(mousedown.defaultPrevented).toBe(true);
      expect(heading.dataset.headingLevel).toBe(level);
      expect(field.dataset.state).toBe("editing");
    }
    expect(editorElement(field).querySelector("h1, h2, h3")).toBeNull();

    await dispatch(heading, new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    expect(editorElement(field).querySelector("h1")?.textContent).toBe("Read the brief before the call.");
    expect(onChange).toHaveBeenCalled();

    await dispatch(editorElement(field), new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(field.dataset.state).toBe("display");
    expect(field.querySelector("[data-formatting-toolbar]")).not.toBeNull();
  });

  it("leaves the keyboard on the button that started the editing, so its window stays open", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const field = await renderField(host);
    const link = field.querySelector<HTMLElement>("button[aria-label='Editor.link']");
    if (!link) throw new Error("Missing link button");
    act(() => link.focus());

    await dispatch(link, new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

    expect(field.dataset.state).toBe("editing");
    expect(document.activeElement).toBe(link);
  });

  it("measures overflow only while collapsed, so typing queues no overflow updates", async () => {
    const observers: FakeResizeObserver[] = [];
    class FakeResizeObserver {
      constructor(private readonly callback: ResizeObserverCallback) {
        observers.push(this);
      }
      observe() {
        queueMicrotask(() => this.callback([], this as unknown as ResizeObserver));
      }
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const content = (element: HTMLElement) => element.hasAttribute("data-editor-content");
    const scrollHeight = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return content(this) ? 240 : 0;
    });
    const clientHeight = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return content(this) ? 96 : 0;
    });
    try {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      roots.add(root);
      const render = (text: string) =>
        act(async () => {
          root.render(
            createElement(FormattedTextField, {
              data: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
              flush: true,
              label: "Notes",
              onChange: vi.fn(),
            }),
          );
          await Promise.resolve();
        });

      const typed = "Formatted notes card 1280 " + "Unbroken".repeat(12);
      for (let length = 1; length <= typed.length; length += 1) await render(typed.slice(0, length));
      const field = host.querySelector<HTMLElement>("[data-formatted-text-field]");
      if (!field) throw new Error("Missing formatted text field");
      expect(field.dataset.state).toBe("editing");
      expect(observers).toHaveLength(0);

      await dispatch(editorElement(field), new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(field.dataset.state).toBe("display");
      expect(observers).toHaveLength(1);
      expect(field.textContent).toContain("Common.actions.showMore");
    } finally {
      scrollHeight.mockRestore();
      clientHeight.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("marks a wrong value on the control that takes the focus and names the error text there", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const wrong = { describedBy: "notes-error", invalid: true };
    const field = await renderField(host, vi.fn(), false, wrong);
    const invalid = () => Array.from(field.querySelectorAll('[aria-invalid="true"], [data-invalid="true"]'));

    const trigger = field.querySelector("[data-edit-trigger]");
    expect(invalid()).toEqual([trigger]);
    expect(trigger?.getAttribute("aria-describedby")).toBe("notes-error");

    await dispatch(area(field), new MouseEvent("click", { bubbles: true }));
    expect(invalid()).toEqual([editorElement(field)]);
    expect(editorElement(field).getAttribute("aria-describedby")).toBe("notes-error");
  });

  it("takes the mark back once the value is right, without a new editor", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.add(root);
    const show = (state: { describedBy?: string; invalid: boolean }) =>
      act(async () => {
        root.render(
          createElement(FormattedTextField, {
            data: DOCUMENT,
            flush: true,
            label: "Notes",
            onChange: vi.fn(),
            ...state,
          }),
        );
        await Promise.resolve();
      });

    await show({ describedBy: "notes-error", invalid: true });
    const editor = host.querySelector(".ProseMirror");
    expect(editor?.getAttribute("aria-invalid")).toBe("true");

    await show({ invalid: false });
    expect(host.querySelector(".ProseMirror")).toBe(editor);
    expect(editor?.hasAttribute("aria-invalid")).toBe(false);
    expect(editor?.hasAttribute("aria-describedby")).toBe(false);
  });

  it("shows no toolbar on a read-only field", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const field = await renderField(host, vi.fn(), true);
    expect(field.querySelector("[data-formatting-toolbar]")).toBeNull();
    expect(field.querySelector("button[aria-label='RecordModel.editValue']")).toBeNull();
    expect(area(field).className).not.toContain("cursor-text");
  });

  describe("that is locked while its record is saved", () => {
    async function saveWhileEditing(meanwhile: () => void, rightAfter: () => void = () => undefined) {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      roots.add(root);
      const show = (readOnly: boolean) =>
        act(async () => {
          root.render(createElement(FormattedTextField, { data: DOCUMENT, label: "Notes", readOnly }));
          await Promise.resolve();
        });
      const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      await show(false);
      const field = host.querySelector<HTMLElement>("[data-formatted-text-field]");
      if (!field) throw new Error("Missing formatted text field");
      await dispatch(area(field), new MouseEvent("click", { bubbles: true }));
      await nextFrame();
      expect(document.activeElement).toBe(editorElement(field));

      await show(true);
      expect(field.dataset.state).toBe("display");
      act(() => editorElement(field).blur());
      act(meanwhile);
      await show(false);
      act(rightAfter);
      await nextFrame();
      return field;
    }

    it.each([
      ["while the record is saved", (goOn: () => void) => saveWhileEditing(goOn)],
      ["right after the answer", (goOn: () => void) => saveWhileEditing(() => undefined, goOn)],
    ])("leaves the cursor in the field somebody has gone on to %s", async (_when, save) => {
      const next = document.createElement("input");
      document.body.append(next);

      const field = await save(() => next.focus());

      expect(document.activeElement).toBe(next);
      expect(field.dataset.state).toBe("display");
    });

    it("leaves the cursor in a message to Mate", async () => {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      roots.add(root);
      act(() => root.render(createElement("div", assistantSurfaceProps(), createElement("textarea"))));
      const message = host.querySelector("textarea");

      const field = await saveWhileEditing(() => message?.focus());

      expect(document.activeElement).toBe(message);
      expect(field.dataset.state).toBe("display");
    });

    it("stays closed after a click on a place that takes no focus", async () => {
      const beside = document.createElement("p");
      document.body.append(beside);

      const field = await saveWhileEditing(() => {
        beside.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      });

      expect(field.dataset.state).toBe("display");
    });

    it("goes on with the text when nobody has left it", async () => {
      const field = await saveWhileEditing(() => undefined);

      expect(document.activeElement).toBe(editorElement(field));
      expect(field.dataset.state).toBe("editing");
    });
  });
});
