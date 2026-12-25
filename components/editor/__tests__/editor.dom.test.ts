import type { Editor as TiptapEditor } from "@tiptap/core";
import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { host?: string }) => (values?.host ? `${key} ${values.host}` : key),
}));

import { forgetLoadedRemoteImages } from "@/core/rich-text/remote-image";

import { Editor } from "../editor";

const roots = new Set<Root>();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  for (const root of roots) act(() => root.unmount());
  roots.clear();
  document.body.innerHTML = "";
});

async function renderEditor(root: Root, data: object | undefined, onChange: (data: object) => void, readOnly = false) {
  await act(async () => {
    root.render(createElement(Editor, { data, onChange, readOnly, label: "Notes" }));
    await Promise.resolve();
  });
}

describe("Editor", () => {
  it("clears previously populated controlled notes without reporting a content edit", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.add(root);
    const onChange = vi.fn();
    const notes = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Old notes" }] }] };
    await renderEditor(root, notes, onChange);
    expect(container.querySelector(".ProseMirror")?.textContent).toBe("Old notes");
    await renderEditor(root, undefined, onChange);
    expect(container.querySelector(".ProseMirror")?.textContent).toBe("");
    expect(onChange).not.toHaveBeenCalled();
  });
  it.each([
    { label: "missing notes", data: undefined, text: "" },
    {
      label: "existing notes",
      data: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Existing notes" }] }] },
      text: "Existing notes",
    },
  ])("preserves $label without reporting edits across save and retry modes", async ({ data, text }) => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.add(root);
    const onChange = vi.fn();

    await renderEditor(root, data, onChange);
    expect(container.querySelector(".ProseMirror")?.textContent).toBe(text);
    expect(onChange).not.toHaveBeenCalled();

    for (const readOnly of [true, false, true, false]) {
      await renderEditor(root, data, onChange, readOnly);
      expect(container.querySelector(".ProseMirror")?.getAttribute("contenteditable")).toBe(String(!readOnly));
      expect(container.querySelector(".ProseMirror")?.textContent).toBe(text);
      expect(onChange).not.toHaveBeenCalled();
    }

    const editor = container.querySelector(".ProseMirror");
    if (!editor) throw new Error("Missing Notes editor");
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: { types: ["text/plain"], getData: (type: string) => (type === "text/plain" ? "New notes" : "") },
    });
    await act(async () => {
      editor.dispatchEvent(paste);
      await Promise.resolve();
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        type: "doc",
        content: expect.arrayContaining([expect.objectContaining({ type: "paragraph" })]),
      }),
    );
    expect(JSON.stringify(onChange.mock.calls[0][0])).toContain("New notes");
  });

  it("keeps the cursor at its place when another text arrives while somebody writes", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.add(root);
    const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
    await renderEditor(root, { type: "doc", content: [paragraph("One two"), paragraph("The end")] }, vi.fn());
    const field = container.querySelector<HTMLElement & { editor: TiptapEditor }>(".ProseMirror");
    if (!field) throw new Error("Missing Notes editor");
    field.tabIndex = 0;
    act(() => {
      field.editor.commands.setTextSelection(5);
      field.focus();
    });
    expect(field.editor.isFocused).toBe(true);

    await renderEditor(root, { type: "doc", content: [paragraph("One, two"), paragraph("The end")] }, vi.fn());
    expect(field.textContent).toBe("One, twoThe end");
    expect(field.editor.state.selection.from).toBe(5);

    await renderEditor(root, { type: "doc", content: [paragraph("One")] }, vi.fn());
    expect(field.editor.state.selection.from).toBe(4);
  });
});

describe("Tab in a text", () => {
  beforeEach(() => {
    const rects = { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() };
    Object.assign(Range.prototype, rects);
    Object.assign(Text.prototype, rects);
  });

  const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
  const list = {
    type: "bulletList",
    content: ["One", "Two"].map((text) => ({ type: "listItem", content: [paragraph(text)] })),
  };
  const table = {
    type: "table",
    content: [{ type: "tableRow", content: ["A", "B"].map((c) => ({ type: "tableCell", content: [paragraph(c)] })) }],
  };

  async function open(block: object) {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.add(root);
    const onChange = vi.fn();
    await renderEditor(root, { type: "doc", content: [block, paragraph("The end")] }, onChange);
    const text = container.querySelector<HTMLElement & { editor: TiptapEditor }>(".ProseMirror");
    if (!text) throw new Error("Missing Notes editor");
    text.tabIndex = 0;
    act(() => text.focus());
    const place = (word: string) =>
      act(() => {
        text.editor.state.doc.descendants((node, position) => {
          if (node.text === word) text.editor.commands.setTextSelection(position);
        });
      });
    const press = (key: string, shiftKey = false) => {
      const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
      act(() => void text.dispatchEvent(event));
      return event;
    };
    return { onChange, place, press, text };
  }

  it.each([
    ["a list", list, "Two"],
    ["a table", table, "A"],
  ])("leaves %s until somebody writes in it, and again after Escape", async (_name, block, word) => {
    const { onChange, place, press, text } = await open(block);
    const overlay = vi.fn();
    document.addEventListener("keydown", overlay);
    place(word);
    const before = text.innerHTML;

    expect(press("Tab").defaultPrevented).toBe(false);
    expect(press("Tab", true).defaultPrevented).toBe(false);
    expect(text.innerHTML).toBe(before);
    expect(text.hasAttribute("data-local-escape")).toBe(false);

    press("ArrowRight");
    expect(text.hasAttribute("data-local-escape")).toBe(true);
    overlay.mockClear();
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(overlay).not.toHaveBeenCalled();
    expect(press("Tab").defaultPrevented).toBe(false);
    expect(onChange).not.toHaveBeenCalled();

    press("ArrowRight");
    const written = text.editor.state.toJSON();
    expect(press("Tab").defaultPrevented).toBe(true);
    expect(text.editor.state.toJSON()).not.toEqual(written);

    act(() => text.blur());
    act(() => text.focus());
    expect(press("Tab").defaultPrevented).toBe(false);
    document.removeEventListener("keydown", overlay);
  });

  it("moves on inside a table that was just put in from a menu", async () => {
    const { press, text } = await open(paragraph("Start"));
    act(() => void text.editor.chain().focus().insertTable({ rows: 2, cols: 2 }).run());
    expect(press("Tab").defaultPrevented).toBe(true);
  });

  it("leaves Escape to the window outside of lists and tables", async () => {
    const { place, press } = await open(list);
    place("The end");
    press("ArrowRight");
    expect(press("Escape").defaultPrevented).toBe(false);
  });
});

describe("Editor images", () => {
  afterEach(() => forgetLoadedRemoteImages());

  const imageDocument = (src: string) => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "image", attrs: { src, alt: "Logo" } }] }],
  });

  function mount() {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.add(root);
    return { container, root };
  }

  it.each([
    { mode: "read-only", readOnly: true },
    { mode: "editable", readOnly: false },
  ])("requests an image from an outside host only after a click in $mode mode", async ({ readOnly }) => {
    const src = "https://tracker.example.net/pixel.png?viewer=1";
    const { container, root } = mount();
    const onChange = vi.fn();
    await renderEditor(root, imageDocument(src), onChange, readOnly);

    expect(container.querySelector(".editor-image img")).toBeNull();
    expect(container.innerHTML).not.toContain("tracker.example.net/pixel.png");
    const button = container.querySelector<HTMLButtonElement>("button[data-remote-image]");
    expect(button?.type).toBe("button");
    expect(button?.textContent).toBe("Editor.loadRemoteImage tracker.example.net");

    await act(async () => {
      button?.click();
      await Promise.resolve();
    });

    expect(container.querySelector(".editor-image img")?.getAttribute("src")).toBe(src);
    expect(container.querySelector(".editor-image img")?.getAttribute("alt")).toBe("Logo");
    expect(container.querySelector("button[data-remote-image]")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps an image loaded after the viewer chose it when the note is shown again", async () => {
    const src = "https://tracker.example.net/pixel.png";
    const first = mount();
    await renderEditor(first.root, imageDocument(src), vi.fn(), true);
    await act(async () => {
      first.container.querySelector<HTMLButtonElement>("button[data-remote-image]")?.click();
      await Promise.resolve();
    });

    const second = mount();
    await renderEditor(second.root, imageDocument(src), vi.fn(), true);
    expect(second.container.querySelector(".editor-image img")?.getAttribute("src")).toBe(src);
  });

  it.each(["/api/v1/files/file-1/content", `${window.location.origin}/api/w/acme/v1/files/file-1/content`])(
    "shows the uploaded image %s right away",
    async (src) => {
      const { container, root } = mount();
      await renderEditor(root, imageDocument(src), vi.fn(), true);

      expect(container.querySelector(".editor-image img")?.getAttribute("src")).toBe(src);
      expect(container.querySelector("button[data-remote-image]")).toBeNull();
    },
  );
});
