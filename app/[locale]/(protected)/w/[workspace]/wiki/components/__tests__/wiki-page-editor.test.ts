import type { Root } from "react-dom/client";
import type { Editor as TiptapEditor } from "@tiptap/core";
import type { RootStore } from "@/core/stores/root.store";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { observer } from "mobx-react-lite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), delete: vi.fn(), get: vi.fn() }));
vi.mock("../../actions", () => ({
  createWikiPagesAction: actions.create,
  updateWikiPageAction: actions.update,
  deleteWikiPageAction: actions.delete,
  getWikiPageAction: actions.get,
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));

import { Editor } from "@/components/editor/editor";
import { parseMarkdownToJSON } from "@/components/editor/editor.utils";
import { WIKI_HEADING_ID_PREFIX } from "../wiki-page-outline";
import { WikiPageStore } from "../wiki-page.store";

const page = {
  id: "10000000-0000-4000-8000-000000000001",
  title: "Our process",
  markdown: "",
  kind: "knowledge" as const,
  whenToUse: null,

  createdAt: new Date("2026-09-09T00:00:00.000Z"),
  updatedAt: new Date("2026-09-09T00:00:00.000Z"),
};
const roots: Root[] = [];
const containers: HTMLElement[] = [];
const LiveWikiEditor = observer(({ store }: { store: WikiPageStore }) =>
  createElement(Editor, {
    data: store.editorDocument,
    headingIdPrefix: WIKI_HEADING_ID_PREFIX,
    readOnly: !store.takesText,
    onChange: store.onEditorChange,
  }),
);

async function mount(markdown = "") {
  const store = new WikiPageStore(
    {
      userStore: { user: { id: "user-1" }, can: () => true },
    } as unknown as RootStore,
    { ...page, markdown },
    vi.fn(),
  );
  const container = document.createElement("div");
  document.body.append(container);
  containers.push(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(createElement(LiveWikiEditor, { store }));
    await Promise.resolve();
  });
  const editor = container.querySelector<HTMLElement & { editor: TiptapEditor }>(".ProseMirror")?.editor;
  if (!editor) throw new Error("Expected the real Notes editor");
  return { store, editor, container };
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const container of containers.splice(0)) container.remove();
});

describe("Wiki live Notes document", () => {
  it("preserves saved Markdown and clean state when loading toggles editor permissions", async () => {
    const markdown = "**Company**\n\n1) Verify sources.\n2) Check source link.";
    const { store, editor, container } = await mount(markdown);
    const savedDocument = store.editorDocument;
    const editorElement = container.querySelector(".ProseMirror");
    expect(store.hasUnsavedChanges).toBe(false);

    act(() => store.setIsLoading(true));
    expect(editorElement?.getAttribute("contenteditable")).toBe("false");
    expect(store.form.markdown).toBe(markdown);

    act(() => store.setIsLoading(false));
    expect(editorElement?.getAttribute("contenteditable")).toBe("true");
    expect(container.querySelector(".ProseMirror")).toBe(editorElement);
    expect(store.editorDocument).toBe(savedDocument);
    expect(store.form.markdown).toBe(markdown);
    expect(store.hasUnsavedChanges).toBe(false);

    act(() => {
      editor.commands.insertContentAt(1, "New ");
    });
    expect(editor.getText()).toContain("New Company");
    expect(store.hasUnsavedChanges).toBe(true);
  });

  it("renders third-level headings and Markdown links with their semantic elements", async () => {
    const href = "https://example.com/product";
    const { container } = await mount(`### Positioning\n\n[Read the source](${href})`);

    expect(container.querySelector("h3")?.textContent).toBe("Positioning");
    expect(container.querySelector("h3")?.id).toBe("wiki-heading-0");
    expect(container.querySelector<HTMLAnchorElement>("a")?.getAttribute("href")).toBe(href);
  });

  it("renders stable Wiki page links with the exact UUID target", async () => {
    const targetId = "20000000-0000-4000-8000-000000000002";
    const href = `/wiki?page=${targetId}`;
    const { container } = await mount(`[Voice, Tone & Messaging](${href})`);

    const link = container.querySelector<HTMLAnchorElement>("a");
    expect(link).toBeInstanceOf(HTMLAnchorElement);
    expect(link?.getAttribute("href")).toBe(href);
  });

  it("preserves each typed space and the cursor instead of parsing Markdown back", async () => {
    const { store, editor } = await mount();
    act(() => {
      editor.view.dispatch(editor.state.tr.insertText("Hello"));
    });
    act(() => {
      editor.view.dispatch(editor.state.tr.insertText(" "));
    });
    expect(editor.getText()).toBe("Hello ");
    expect(editor.state.selection.from).toBe(7);
    expect(store.editorDocument).toEqual(editor.getJSON());
    expect(store.form.markdown).toBe("Hello ");
    expect(parseMarkdownToJSON(store.form.markdown)).not.toEqual(editor.getJSON());

    act(() => {
      editor.view.dispatch(editor.state.tr.insertText("world"));
    });
    expect(editor.getText()).toBe("Hello world");
    expect(store.form.markdown).toBe("Hello world");
  });

  it("keeps a new paragraph after Enter so the next text lands on the next line", async () => {
    const { store, editor } = await mount();
    act(() => {
      editor.view.dispatch(editor.state.tr.insertText("First paragraph"));
    });
    act(() => {
      editor.commands.keyboardShortcut("Enter");
    });
    expect(editor.getJSON().content).toHaveLength(2);
    expect(store.editorDocument).toEqual(editor.getJSON());

    act(() => {
      editor.view.dispatch(editor.state.tr.insertText("Second paragraph"));
    });
    expect(editor.getJSON().content).toMatchObject([
      { type: "paragraph", content: [{ type: "text", text: "First paragraph" }] },
      { type: "paragraph", content: [{ type: "text", text: "Second paragraph" }] },
    ]);
    expect(store.form.markdown).toBe("First paragraph\n\nSecond paragraph");
  });

  it("rebuilds from canonical Markdown only for reset, load, and a Save that stored something visibly different", async () => {
    const { store, editor } = await mount("Original");
    act(() => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      editor.view.dispatch(editor.state.tr.insertText(" changed "));
    });
    expect(editor.getText()).toBe("Original changed ");
    act(() => store.resetDocument());
    expect(editor.getText()).toBe("Original");
    expect(store.hasUnsavedChanges).toBe(false);

    act(() => store.load({ ...page, markdown: "Reloaded" }));
    expect(editor.getText()).toBe("Reloaded");
    act(() => {
      editor.commands.setTextSelection({ from: 1, to: 9 });
      editor.commands.setUnderline();
      editor.commands.insertContentAt(9, " change");
    });
    expect(editor.getHTML()).toContain("<u>");
    actions.update.mockResolvedValue({
      ok: true,
      data: { ...page, markdown: "Reloaded change", updatedAt: new Date("2026-09-10T00:00:00.000Z") },
    });
    await act(async () => {
      await store.onSubmit();
    });
    expect(editor.getHTML()).not.toContain("<u>");
    expect(store.editorDocument).toEqual(parseMarkdownToJSON("Reloaded change"));
    expect(store.hasUnsavedChanges).toBe(false);
  });

  it("lets somebody write on in the same place while and after a page is saved", async () => {
    const { store, editor, container } = await mount("- One\n- Two\n\nThe end");
    const endOfFirstItem = 6;
    const write = (text: string) =>
      act(() => {
        editor.view.dispatch(editor.state.tr.insertText(text));
      });
    act(() => void editor.commands.setTextSelection(endOfFirstItem));
    write(" and ");
    let finish!: (value: unknown) => void;
    actions.update.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    let saving!: Promise<void>;
    act(() => {
      saving = store.onSubmit();
    });
    expect(container.querySelector(".ProseMirror")?.getAttribute("contenteditable")).toBe("true");

    const save = (sent: string) => ({
      ok: true,
      data: { ...page, markdown: sent, updatedAt: new Date("2026-09-10T00:00:00.000Z") },
    });
    await act(async () => {
      finish(save("- One and\n\n- Two\n\nThe end"));
      await saving;
    });
    expect(store.hasUnsavedChanges).toBe(false);
    expect(editor.state.selection.from).toBe(endOfFirstItem + " and ".length);

    write("a half");
    expect(store.form.markdown).toBe("- One and a half\n\n- Two\n\nThe end");
    act(() => {
      actions.update.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
      saving = store.onSubmit();
    });
    write(", more");
    await act(async () => {
      finish(save("- One and a half\n\n- Two\n\nThe end"));
      await saving;
    });
    write(" or less");

    expect(store.form.markdown).toBe("- One and a half, more or less\n\n- Two\n\nThe end");
    expect(store.hasUnsavedChanges).toBe(true);
  });

  it("loads a fenced block as a code block and saves edits back as the same fenced block", async () => {
    const { store, editor, container } = await mount("Steps:\n\n```bash\nyarn install\n```");

    expect(container.querySelector("pre code")?.textContent).toBe("yarn install");
    expect(editor.getJSON().content?.[1]).toMatchObject({ type: "codeBlock", attrs: { language: "bash" } });

    act(() => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      editor.view.dispatch(editor.state.tr.insertText("\nyarn dev"));
    });
    expect(store.form.markdown).toBe("Steps:\n\n```bash\nyarn install\nyarn dev\n```");
    expect(store.hasUnsavedChanges).toBe(true);
  });

  it("turns a typed fence into a code block with its language", async () => {
    const { store, editor } = await mount();
    act(() => {
      editor.view.dispatch(editor.state.tr.insertText("```sql"));
    });
    act(() => {
      const { from, to } = editor.state.selection;
      editor.view.someProp("handleTextInput", (handle) => handle(editor.view, from, to, " ", () => editor.state.tr));
    });
    act(() => {
      editor.view.dispatch(editor.state.tr.insertText("select 1;"));
    });

    expect(editor.getJSON().content?.[0]).toMatchObject({ type: "codeBlock", attrs: { language: "sql" } });
    expect(store.form.markdown).toBe("```sql\nselect 1;\n```");
  });
});
