import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import { type Finding, lineOf } from "./finding";

/** A click area covers a whole surface, a handle is dragged: neither has a base component of its own. */
export type NativeControl = Finding & { kind: "control" | "click area" | "handle" };

const NATIVE_CONTROLS: ReadonlySet<string> = new Set(["button", "input", "select", "textarea"]);
const TAKEN_OUT_OF_THE_FLOW = /(?<![\w-])absolute(?![\w-])/;
const COVERS_ITS_SURFACE = /(?<![\w-])inset-0(?![\w./-])/;
const IS_DRAGGED = /(?<![\w-])cursor-(?:grab|(?:col|row|ew|ns)-resize)(?![\w-])/;

const PROBLEMS: Record<NativeControl["kind"], string> = {
  control: "is written by hand, take the one from components/ui",
  "click area": "covers a whole surface, take a shared one or name the file as an exception with its reason",
  handle: "is dragged, take a shared one or name the file as an exception with its reason",
};

function attributeText(element: ts.JsxOpeningLikeElement, name: string): string {
  const attribute = element.attributes.properties.find(
    (property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === name,
  );
  return attribute?.initializer?.getText() ?? "";
}

function kindOf(element: ts.JsxOpeningLikeElement): NativeControl["kind"] {
  const classNames = attributeText(element, "className");
  if (IS_DRAGGED.test(classNames)) return "handle";
  return TAKEN_OUT_OF_THE_FLOW.test(classNames) && COVERS_ITS_SURFACE.test(classNames) ? "click area" : "control";
}

/** The controls of the browser that a file writes itself. A hidden input is no control, it only carries a value. */
export function nativeControls(file: string, text = readSourceText(file)): NativeControl[] {
  const source = parseSource(file, text);
  const found: NativeControl[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningLikeElement(node)) {
      const tag = node.tagName.getText(source);
      if (NATIVE_CONTROLS.has(tag) && !/^["']hidden["']$/.test(attributeText(node, "type"))) {
        const kind = kindOf(node);
        found.push({ place: file, problem: `${file}:${lineOf(source, node)}: <${tag}> ${PROBLEMS[kind]}`, kind });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
