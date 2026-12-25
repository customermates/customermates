import ts from "typescript";
import { describe, expect, it } from "vitest";

import { unwrap } from "./exception-registry";
import { type ModuleGraph, fixtureGraph, isModuleSource, repositoryGraph } from "./module-graph";
import { APPLICATION_DIRECTORIES } from "./scan-directories";
import { REPO_SCAN_TIMEOUT_MS, hasDirective, isTestPath, repoFiles } from "./walk";

const MEMOIZES = new Set(["observer", "memo", "React.memo"]);

function memoizedExports(source: ts.SourceFile): Set<string> {
  const memoized = new Set<string>();
  const exported = new Set<string>();
  const isMemoized = (expression: ts.Expression | undefined) => {
    const value = expression && unwrap(expression);
    if (!value) return false;
    if (ts.isIdentifier(value)) return memoized.has(value.text);
    return ts.isCallExpression(value) && MEMOIZES.has(value.expression.getText(source));
  };

  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const isExported = statement.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword);
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!ts.isIdentifier(name) || !isMemoized(initializer)) continue;
      memoized.add(name.text);
      if (isExported) exported.add(name.text);
    }
  }
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement) && isMemoized(statement.expression)) exported.add("default");
    if (!ts.isExportDeclaration(statement) || !statement.exportClause || !ts.isNamedExports(statement.exportClause))
      continue;
    for (const { name, propertyName } of statement.exportClause.elements)
      if (memoized.has((propertyName ?? name).text)) exported.add(name.text);
  }
  return exported;
}

function memoizedServerRenderedRoots(graph: ModuleGraph, files: readonly string[]): string[] {
  const isClientFile = (file: string) => hasDirective(file, "use client", graph.text(file));
  return files
    .filter((file) => !isClientFile(file))
    .flatMap((file) =>
      graph.references(file).flatMap(({ specifier, names }) => {
        const rendered = names.filter(({ local }) => new RegExp(`<${local}[\\s/>]`).test(graph.text(file)));
        const target = rendered.length > 0 ? graph.resolve(file, specifier) : undefined;
        if (!isModuleSource(target) || !isClientFile(target)) return [];
        const memoized = memoizedExports(graph.source(target));
        return rendered
          .filter(({ name }) => memoized.has(name))
          .map(({ name }) => `${file} renders the memoized ${name} from ${target}`);
      }),
    );
}

describe("client components rendered by a server file", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("are plain components, so that a refresh of the page keeps what the visitor typed", () => {
    const files = repoFiles(APPLICATION_DIRECTORIES, /\.tsx$/).filter((file) => !isTestPath(file));
    const violations = memoizedServerRenderedRoots(repositoryGraph(), files);
    expect(violations, `${violations.join("\n")}\nexport it through serverRenderedClient`).toEqual([]);
  });

  it("are reported when the export itself is memoized", () => {
    const files = {
      "app/page.tsx":
        'import { Direct, Wrapped as Shown, Unused } from "@/components/tool";\nexport default () => (<><Direct /><Shown /></>);\n',
      "app/client-page.tsx":
        '"use client";\nimport { Direct } from "@/components/tool";\nexport default () => <Direct />;\n',
      "components/tool.tsx":
        '"use client";\nexport const Direct = observer(function Direct() {});\nexport const Unused = memo(View);\nexport const Wrapped = serverRenderedClient(View);\n',
    };
    expect(memoizedServerRenderedRoots(fixtureGraph(files), Object.keys(files))).toEqual([
      "app/page.tsx renders the memoized Direct from components/tool.tsx",
    ]);
  });

  it("are reported under another name, too", () => {
    const files = {
      "app/page.tsx": 'import { Direct as Shown } from "@/components/tool";\nexport default () => <Shown />;\n',
      "components/tool.tsx": '"use client";\nexport const Direct = React.memo(View);\n',
    };
    expect(memoizedServerRenderedRoots(fixtureGraph(files), Object.keys(files))).toEqual([
      "app/page.tsx renders the memoized Direct from components/tool.tsx",
    ]);
  });

  it.each([
    "export default observer(function Tool() {});",
    "const Tool = memo(View);\nexport default Tool;",
    "const Tool = observer<Props>(View);\nexport { Tool as default };",
    "const Tool = observer(View) as typeof View;\nexport default Tool;",
    "export default (memo(View) satisfies typeof View);",
  ])("are reported when the file exports it as %j", (text) => {
    const files = {
      "app/page.tsx": 'import Tool from "@/components/tool";\nexport default () => <Tool />;\n',
      "components/tool.tsx": `"use client";\n${text}\n`,
    };
    expect(memoizedServerRenderedRoots(fixtureGraph(files), Object.keys(files))).toHaveLength(1);
  });
});
