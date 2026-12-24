import ts from "typescript";
import { describe, expect, it } from "vitest";

import { REPO_SCAN_TIMEOUT_MS, parseSource, readSourceText, repoFiles } from "./walk";

function classesIn(source: ts.SourceFile): string[] {
  const classes: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      classes.push(`${node.name?.text ?? "<anonymous>"}:${line}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return classes;
}

function classesInFile(file: string): string[] {
  const words = readSourceText(file).match(/\bclass\b/g) ?? [];
  return words.length > 1 ? classesIn(parseSource(file)) : [];
}

describe("one class per TypeScript file", () => {
  it("counts abstract classes, nested declarations and anonymous class expressions", () => {
    const text = "abstract class Repo {}\nclass Interactor {}\nconst Factory = class {};";

    expect(classesIn(parseSource("fixture.ts", text))).toEqual(["Repo:1", "Interactor:2", "<anonymous>:3"]);
  });

  it("ignores class-looking text and class methods", () => {
    const text = 'const text = "class Other {}"; class One { method() {} }';

    expect(classesIn(parseSource("fixture.ts", text))).toEqual(["One:1"]);
  });

  it(
    "holds in the whole repository, tests and scripts included",
    () => {
      const files = repoFiles(["."], /\.tsx?$/);
      const violations = files
        .map((file) => ({ file, classes: classesInFile(file) }))
        .filter(({ classes }) => classes.length > 1)
        .map(({ file, classes }) => `${file}: ${classes.join(", ")}`);

      expect(files).toEqual(expect.arrayContaining(["env.ts", "core/di.ts", "tests/conventions/walk.ts"]));
      expect(violations, violations.join("\n")).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
