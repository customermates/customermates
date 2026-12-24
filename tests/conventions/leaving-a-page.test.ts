import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import type { ModuleGraph } from "./module-graph";
import { fixtureGraph, isTestFile, repositoryGraph, runtimeSpecifiers } from "./module-graph";
import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, readSourceText, walkFiles } from "./walk";

const SCANNED_DIRECTORIES = [...UI_DIRECTORIES, "core", "hooks", "i18n"];
const WAYS_OUT = new Set(["assign", "reload", "replace"]);

function isLocation(node: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(node)) return node.name.text === "location";
  return ts.isIdentifier(node) && node.text === "location";
}

function isDirectWayOut(node: ts.Node): boolean {
  if (ts.isCallExpression(node)) {
    const { expression } = node;
    return (
      ts.isPropertyAccessExpression(expression) &&
      WAYS_OUT.has(expression.name.text) &&
      isLocation(expression.expression)
    );
  }
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(node.left) &&
    node.left.name.text === "href" &&
    isLocation(node.left.expression)
  );
}

function holdsServerActions(source: ts.SourceFile): boolean {
  const [first] = source.statements;
  return Boolean(
    first &&
      ts.isExpressionStatement(first) &&
      ts.isStringLiteral(first.expression) &&
      first.expression.text === "use server",
  );
}

function callsTheServer(graph: ModuleGraph, file: string): boolean {
  return runtimeSpecifiers(graph.source(file)).some((specifier) => {
    const target = graph.resolve(file, specifier);
    return target !== undefined && /\.tsx?$/.test(target) && holdsServerActions(graph.source(target));
  });
}

function directWaysOut(graph: ModuleGraph, file: string): string[] {
  const source = graph.source(file);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (isDirectWayOut(node)) found.push(`${file}: ${node.getText(source)}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found.length > 0 && callsTheServer(graph, file) ? found : [];
}

describe("leaving a page after a server action", () => {
  it(
    "goes through core/browser/leaving-page.ts, so an answer that is cut off is no error",
    () => {
      const files = SCANNED_DIRECTORIES.flatMap((directory) =>
        walkFiles(
          join(REPO_ROOT, directory),
          (path) => /\.tsx?$/.test(path) && readSourceText(path).includes("location"),
        ),
      )
        .map((path) => relative(REPO_ROOT, path))
        .filter((file) => !isTestFile(file));

      expect(files.length).toBeGreaterThan(20);
      expect(files.flatMap((file) => directWaysOut(repositoryGraph(), file))).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("reports every direct way out beside a server action, and nothing else", () => {
    const graph = fixtureGraph({
      "sign-in/actions.ts": '"use server";\nexport async function signIn() {}',
      "sign-in/form.store.ts": [
        'import { signIn } from "./actions";',
        "export async function submit() {",
        "  await signIn();",
        '  window.location.assign("/dashboard");',
        "  location.reload();",
        '  window.location.href = "/dashboard";',
        '  router.replace("/dashboard");',
        "}",
      ].join("\n"),
      "help/mail-link.ts": 'export const write = () => window.location.assign("mailto:help@example.test");',
    });

    expect(directWaysOut(graph, "sign-in/form.store.ts")).toEqual([
      'sign-in/form.store.ts: window.location.assign("/dashboard")',
      "sign-in/form.store.ts: location.reload()",
      'sign-in/form.store.ts: window.location.href = "/dashboard"',
    ]);
    expect(directWaysOut(graph, "help/mail-link.ts")).toEqual([]);
  });
});
