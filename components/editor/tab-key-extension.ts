import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

const writingKey = new PluginKey<boolean>("tabKey");
const TAB_BLOCKS = new Set(["listItem", "table", "taskItem"]);
const KEYS_WITHOUT_WRITING = new Set(["Alt", "Control", "Escape", "Meta", "Shift", "Tab"]);

function setWriting(view: EditorView, writing: boolean) {
  if (view.isDestroyed || writingKey.getState(view.state) === writing) return;
  view.dispatch(view.state.tr.setMeta(writingKey, writing).setMeta("addToHistory", false));
}

function keepsTab(state: EditorState) {
  if (!writingKey.getState(state)) return false;
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) if (TAB_BLOCKS.has($from.node(depth).type.name)) return true;
  return false;
}

export const TabKey = Extension.create({
  name: "tabKey",
  addProseMirrorPlugins() {
    return [
      new Plugin<boolean>({
        key: writingKey,
        state: {
          init: () => false,
          apply: (transaction, writing) => {
            const next: unknown = transaction.getMeta(writingKey);
            if (typeof next === "boolean") return next;
            const byPerson =
              transaction.getMeta("preventUpdate") === undefined &&
              transaction.getMeta("appendedTransaction") === undefined;
            return writing || (transaction.docChanged && byPerson);
          },
        },
        props: {
          attributes: (state): Record<string, string> => (keepsTab(state) ? { "data-local-escape": "" } : {}),
          handleDOMEvents: {
            blur: (view) => {
              if (document.activeElement !== view.dom) setWriting(view, false);
              return false;
            },
            keydown: (view, event) => {
              if (event.key === "Tab") return !keepsTab(view.state);
              if (!KEYS_WITHOUT_WRITING.has(event.key)) setWriting(view, true);
              return false;
            },
            mousedown: (view) => {
              setWriting(view, true);
              return false;
            },
          },
        },
        view: (view) => {
          const releaseTab = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || !keepsTab(view.state)) return;
            event.preventDefault();
            event.stopPropagation();
            setWriting(view, false);
          };
          view.dom.addEventListener("keydown", releaseTab);
          return { destroy: () => view.dom.removeEventListener("keydown", releaseTab) };
        },
      }),
    ];
  },
});
