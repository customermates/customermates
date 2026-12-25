import { Fragment, type Mark, type Node } from "@tiptap/pm/model";

import { editorSchema } from "./document-schema";

const isLineBreak = (node: Node) => node.type.name === "hardBreak";

export const carriesWords = (node: Node) => !isLineBreak(node) && (!node.isText || Boolean(node.text?.trim()));

const isCode = (node: Node) => node.marks.some((mark) => mark.type.name === "code");

const EMPHASIS = new Set(["bold", "italic", "strike"]);
const SIGN = /[\p{P}\p{S}]/u;
const LETTER = /[^\s\p{P}\p{S}]/u;

function withoutSignsAtLetters(inlines: Node[], side: "start" | "end"): Node[] {
  const atStart = side === "start";

  return inlines.flatMap((node, index) => {
    const neighbour = inlines[index + (atStart ? -1 : 1)];
    if (!node.isText || !neighbour?.isText) return [node];

    const own = node.marks.filter((mark) => EMPHASIS.has(mark.type.name) && !mark.isInSet(neighbour.marks));
    const touching = [...(neighbour.text ?? "")].at(atStart ? -1 : 0) ?? "";
    if (own.length === 0 || !LETTER.test(touching)) return [node];

    const characters = [...(node.text ?? "")];
    const isOther = (character: string) => !SIGN.test(character);
    const cut = atStart ? characters.findIndex(isOther) : characters.findLastIndex(isOther) + 1;
    const plain = node.marks.filter((mark) => !own.includes(mark));
    if (!characters.some(isOther)) return [node.mark(plain)];

    return [characters.slice(0, cut), characters.slice(cut)].flatMap((part, position) =>
      part.length > 0 ? [editorSchema.text(part.join(""), (position === 0) === atStart ? plain : node.marks)] : [],
    );
  });
}

function nestedByReach(inlines: Node[]): Node[] {
  const reach = new Map<Mark, number>();

  return inlines
    .toReversed()
    .map((node, index, reversed) => {
      const next = reversed[index - 1];
      for (const mark of node.marks) {
        const continued = next?.marks.find((other) => other.eq(mark));
        reach.set(mark, 1 + ((continued && reach.get(continued)) ?? 0));
      }
      if (isCode(node)) return node;
      return node.mark(node.marks.toSorted((left, right) => (reach.get(right) ?? 0) - (reach.get(left) ?? 0)));
    })
    .toReversed();
}

export function withMarkdownInlines(block: Node): Node {
  const inlines = block.content.content.map((node) =>
    node.mark(node.marks.filter((mark) => mark.type.name !== "underline")),
  );
  const nextWords: Array<Node | undefined> = [];
  inlines.reduceRight<Node | undefined>((next, node, index) => {
    nextWords[index] = next;
    return carriesWords(node) ? node : next;
  }, undefined);
  let lastWords: Node | undefined;
  const written: Node[] = [];
  let beginsLine = true;

  inlines.forEach((node, index) => {
    if (isLineBreak(node)) {
      const next = nextWords[index];
      if (!next) return;
      written.push(
        node.mark(node.marks.filter((mark) => lastWords && mark.isInSet(lastWords.marks) && mark.isInSet(next.marks))),
      );
      beginsLine = true;
      return;
    }
    if (carriesWords(node)) lastWords = node;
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

  const readable = withoutSignsAtLetters(withoutSignsAtLetters(written, "start"), "end");
  return block.copy(Fragment.from(nestedByReach(readable)));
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
