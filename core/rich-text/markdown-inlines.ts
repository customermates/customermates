import { Fragment, type Node } from "@tiptap/pm/model";

import { editorSchema } from "./document-schema";

export const isLineBreak = (node: Node) => node.type.name === "hardBreak";

export const carriesWords = (node: Node) => !isLineBreak(node) && (!node.isText || Boolean(node.text?.trim()));

const isCode = (node: Node) => node.marks.some((mark) => mark.type.name === "code");

export function withMarkdownInlines(block: Node): Node {
  const inlines = block.content.content.map((node) =>
    node.mark(node.marks.filter((mark) => mark.type.name !== "underline")),
  );
  const lastWords = inlines.findLastIndex(carriesWords);
  const written: Node[] = [];
  let beginsLine = true;

  inlines.forEach((node, index) => {
    if (isLineBreak(node)) {
      if (index > lastWords) return;
      written.push(node);
      beginsLine = true;
      return;
    }
    if (!node.isText) {
      written.push(node);
      beginsLine = false;
      return;
    }

    const words = (node.text ?? "").replace(/[\r\n]+/g, " ");
    const text = beginsLine && !isCode(node) ? words.replace(/^[ \t]+/, "") : words;
    if (!text) return;
    written.push(editorSchema.text(text, node.marks));
    beginsLine = false;
  });

  return block.copy(Fragment.from(written));
}

export function beginsMarkdownLine(parent: Node, index: number, text: Node): boolean {
  if (index === 0) return text.marks.length === 0;

  const previous = parent.child(index - 1);
  return isLineBreak(previous) && text.marks.every((mark) => mark.isInSet(previous.marks));
}

export function escapeLineStart(text: string): string {
  return text
    .replace(/^(?:[->]|\+(?=\s|$)|#{1,6}(?=\s|$)|=+\s*$|[|:][-:|\s]*$)/, "\\$&")
    .replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2");
}
