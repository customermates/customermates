import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import { type Finding, lineOf } from "./finding";

const SAYS_WRONG = "aria-invalid";
const SAYS_WHY = "aria-describedby";

type Attributes = ts.JsxAttributes | ts.ObjectLiteralExpression;

/** The objects written into a spread, also the ones that a condition adds: `...(wrong ? { … } : {})`. */
function objectsIn(expression: ts.Expression): ts.ObjectLiteralExpression[] {
  if (ts.isObjectLiteralExpression(expression)) return [expression];
  if (ts.isParenthesizedExpression(expression)) return objectsIn(expression.expression);
  if (ts.isConditionalExpression(expression))
    return [...objectsIn(expression.whenTrue), ...objectsIn(expression.whenFalse)];
  if (ts.isBinaryExpression(expression)) return [...objectsIn(expression.left), ...objectsIn(expression.right)];
  return [];
}

/** The attributes written in one place, with the objects that take part in it. */
function attributesIn(attributes: Attributes): { names: Set<string>; objects: ts.ObjectLiteralExpression[] } {
  const names = new Set<string>();
  const objects: ts.ObjectLiteralExpression[] = [];
  for (const property of attributes.properties) {
    if (ts.isJsxSpreadAttribute(property) || ts.isSpreadAssignment(property)) {
      for (const object of objectsIn(property.expression)) {
        const inner = attributesIn(object);
        inner.names.forEach((name) => names.add(name));
        objects.push(object, ...inner.objects);
      }
    } else if (property.name) {
      names.add(ts.isStringLiteral(property.name) ? property.name.text : property.name.getText());
    }
  }
  return { names, objects };
}

/** The controls of a file that say to a screen reader that they are wrong and leave out the text that says why. */
export function unlinkedInvalidControls(file: string, text = readSourceText(file)): Finding[] {
  if (!text.includes(SAYS_WRONG)) return [];
  const source = parseSource(file, text);
  const found: Finding[] = [];
  const seen = new Set<ts.Node>();
  const check = (node: ts.Node, attributes: Attributes, what: string) => {
    const { names, objects } = attributesIn(attributes);
    objects.forEach((object) => seen.add(object));
    if (!names.has(SAYS_WRONG) || names.has(SAYS_WHY)) return;
    const problem = `${what} says that it is wrong and not why, name the text of the error in ${SAYS_WHY}`;
    found.push({ place: file, problem: `${file}:${lineOf(source, node)}: ${problem}` });
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningLikeElement(node)) check(node, node.attributes, `<${node.tagName.getText(source)}>`);
    else if (ts.isObjectLiteralExpression(node) && !seen.has(node)) check(node, node, "a set of attributes");
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
