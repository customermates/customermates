import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import messages from "@/i18n/locales/en.json";

import { UI_DIRECTORIES } from "./scan-directories";
import { parseSource, readSourceText, REPO_ROOT, walkFiles } from "./walk";

const FORMS_DIRECTORY = join(REPO_ROOT, "components", "forms");
const LABEL_FROM_MESSAGES = "useResolvedFieldLabel(id, label)";

type JsxTag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function jsxTags(file: string): JsxTag[] {
  const found: JsxTag[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(parseSource(file, readSourceText(file)));
  return found;
}

function hasSpread(tag: JsxTag): boolean {
  return tag.attributes.properties.some(ts.isJsxSpreadAttribute);
}

function attribute(tag: JsxTag, name: string): ts.JsxAttribute | undefined {
  return tag.attributes.properties.find(
    (property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === name,
  );
}

function exportedComponents(file: string): string[] {
  return [...readSourceText(file).matchAll(/export (?:const|function) ([A-Z]\w+)/g)].map((match) => match[1]);
}

function fieldsLabelledFromMessages(): Set<string> {
  const files = walkFiles(REPO_ROOT, (path) => path.startsWith(FORMS_DIRECTORY) && path.endsWith(".tsx"));
  const names = new Set(
    files.filter((file) => readSourceText(file).includes(LABEL_FROM_MESSAGES)).flatMap(exportedComponents),
  );
  for (const file of files) {
    if (jsxTags(file).some((tag) => names.has(tag.tagName.getText()) && hasSpread(tag)))
      for (const name of exportedComponents(file)) names.add(name);
  }
  return names;
}

function hasLabelMessage(id: string): boolean {
  const message = id
    .split(".")
    .reduce<unknown>(
      (value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined),
      messages.Common.inputs,
    );
  return typeof message === "string";
}

describe("form field labels", () => {
  const fields = fieldsLabelledFromMessages();
  const usages = walkFiles(
    REPO_ROOT,
    (path) =>
      UI_DIRECTORIES.some((directory) => path.startsWith(join(REPO_ROOT, directory))) &&
      path.endsWith(".tsx") &&
      !path.startsWith(FORMS_DIRECTORY),
  ).flatMap((file) =>
    jsxTags(file)
      .filter((tag) => fields.has(tag.tagName.getText()))
      .map((tag) => ({ file, tag })),
  );

  it("knows the fields that read their label from the messages", () => {
    expect([...fields]).toEqual(
      expect.arrayContaining(["FormInput", "FormTextarea", "FormSelect", "FormAutocomplete"]),
    );
    expect(usages.length).toBeGreaterThan(150);
  });

  it("gives every field without its own label a message to show", () => {
    const unnamed = usages
      .filter(({ tag }) => !attribute(tag, "label") && !hasSpread(tag))
      .flatMap(({ file, tag }) => {
        const id = attribute(tag, "id")?.initializer;
        if (id && ts.isStringLiteral(id) && hasLabelMessage(id.text)) return [];
        return `${relative(REPO_ROOT, file)}: <${tag.tagName.getText()} id=${id?.getText()}>`;
      });

    expect(unnamed).toEqual([]);
  });
});
