import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { Editor as TiptapEditor } from "@tiptap/core";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../editor-floating-menu", () => ({
  EditorFloatingMenu: ({ children }: { children: ReactNode }) =>
    createElement("div", { "data-slash-menu": "" }, children),
}));

import { baseExtensions } from "@/core/rich-text/document-schema";

import { Editor } from "../editor";
import { SlashMenu } from "../slash-menu";
import { opensSlashMenuAt } from "../slash-trigger";

const roots = new Set<Root>();
const editors = new Set<TiptapEditor>();
const scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  for (const root of roots) act(() => root.unmount());
  for (const editor of editors) editor.destroy();
  roots.clear();
  editors.clear();
  vi.unstubAllGlobals();
  if (scrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  document.body.innerHTML = "";
});

function editorWith(content: string, cursor: number) {
  const editor = new TiptapEditor({ extensions: baseExtensions, content });
  editors.add(editor);
  editor.commands.setTextSelection(cursor);
  return editor;
}

function mount() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.add(root);
  return { container, root };
}

describe("typing a slash in rich text", () => {
  it("opens the command menu only at the start of a block or after a space, never inside words or code", () => {
    expect(opensSlashMenuAt(editorWith("<p></p>", 1).state)).toBe(true);
    expect(opensSlashMenuAt(editorWith("<p>and or</p>", 5).state)).toBe(true);
    expect(opensSlashMenuAt(editorWith("<p>and</p>", 4).state)).toBe(false);
    expect(opensSlashMenuAt(editorWith("<p>11</p>", 3).state)).toBe(false);
    expect(opensSlashMenuAt(editorWith("<p>https:</p>", 7).state)).toBe(false);
    expect(opensSlashMenuAt(editorWith("<pre><code>path</code></pre>", 1).state)).toBe(false);
    expect(opensSlashMenuAt(editorWith("<p><code>a b</code></p>", 3).state)).toBe(false);
  });

  it("lets the slash reach the text when it opens the menu, so Escape leaves the typed character", async () => {
    const { container, root } = mount();
    await act(async () => {
      root.render(createElement(Editor, { data: undefined, onChange: vi.fn(), label: "Notes" }));
      await Promise.resolve();
    });
    const prose = container.querySelector<HTMLElement>(".ProseMirror");
    if (!prose) throw new Error("Missing Notes editor");
    const slash = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    await act(async () => {
      prose.dispatchEvent(slash);
      await Promise.resolve();
    });
    expect(slash.defaultPrevented).toBe(false);
    expect(container.querySelector("[data-slash-menu]")).not.toBeNull();
  });

  it("replaces the typed slash with the chosen command and keeps the text around it", async () => {
    const editor = editorWith("<p>Plan /</p>", 7);
    const { container, root } = mount();
    await act(async () => {
      root.render(
        createElement(SlashMenu, { editor, anchorRect: { top: 0, left: 0 }, triggerPosition: 6, onClose: vi.fn() }),
      );
      await Promise.resolve();
    });
    const heading = container.querySelector<HTMLElement>('[cmdk-item][data-value="Editor.heading1"]');
    if (!heading) throw new Error("Missing heading command");
    await act(async () => {
      heading.click();
      await Promise.resolve();
    });
    expect(editor.getJSON().content?.[0]).toEqual({
      type: "heading",
      attrs: expect.objectContaining({ level: 1 }),
      content: [{ type: "text", text: "Plan " }],
    });
  });
});
