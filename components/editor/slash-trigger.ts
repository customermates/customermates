import type { EditorState } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";

export function opensSlashMenuAt(state: EditorState): boolean {
  const { selection } = state;
  if (!selection.empty) return false;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false;
  if ($from.marks().some((mark) => mark.type.spec.code)) return false;
  if ($from.parentOffset === 0) return true;
  return /\s/u.test($from.parent.textBetween($from.parentOffset - 1, $from.parentOffset, undefined, "￼"));
}

export function removeSlashTrigger(editor: Editor, position: number | null) {
  if (position === null || position + 1 > editor.state.doc.content.size) return;
  if (editor.state.doc.textBetween(position, position + 1) !== "/") return;
  editor.commands.deleteRange({ from: position, to: position + 1 });
}
