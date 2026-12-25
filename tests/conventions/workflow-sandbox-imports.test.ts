import ts from "typescript";
import { describe, expect, it } from "vitest";

import { reachedBy, serverGraph } from "./client-graph";
import { type ModuleGraph, fixtureGraph, repositoryGraph } from "./module-graph";
import { REPO_SCAN_TIMEOUT_MS, isTestPath, repoFiles } from "./walk";

// The workflow bundle is evaluated inside a `vm` sandbox that has no `require`. Reaching the
// generated Prisma client from that graph throws `ReferenceError: require is not defined` while the
// workflow session is being created, so every agent turn dies before a single step runs and the
// chat hangs on "Starting…". A type-only import is erased and therefore harmless; a value import
// is not. Functions marked "use step" leave the bundle together with the imports that only they
// use, so what counts is what the functions marked "use workflow" use outside of them.
const FORBIDDEN_MODULE = "generated/prisma";

type Directive = "use step" | "use workflow";

function isMarked(node: ts.Node, directive: Directive): boolean {
  if (!ts.isFunctionDeclaration(node) && !ts.isFunctionExpression(node) && !ts.isArrowFunction(node)) return false;
  if (!node.body || !ts.isBlock(node.body)) return false;
  const [first] = node.body.statements;
  return Boolean(
    first &&
      ts.isExpressionStatement(first) &&
      ts.isStringLiteral(first.expression) &&
      first.expression.text === directive,
  );
}

function declarationsOf(source: ts.SourceFile): Map<string, ts.Node> {
  const declarations = new Map<string, ts.Node>();
  for (const statement of source.statements) {
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name)
      declarations.set(statement.name.text, statement);
    if (ts.isVariableStatement(statement))
      for (const { name, initializer } of statement.declarationList.declarations)
        if (ts.isIdentifier(name) && initializer) declarations.set(name.text, initializer);
  }
  return declarations;
}

// The names that these parts of a file use outside of steps, themselves or through other declarations of the file.
function namesUsedBy(parts: Iterable<ts.Node>, declarations: Map<string, ts.Node>): Set<string> {
  const names = new Set<string>();
  const read = (node: ts.Node): void => {
    if (ts.isTypeNode(node) || isMarked(node, "use step")) return;
    if (ts.isPropertyAccessExpression(node)) return read(node.expression);
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) return read(node.initializer);
    if (ts.isIdentifier(node) && !names.has(node.text)) {
      names.add(node.text);
      const declaration = declarations.get(node.text);
      if (declaration) read(declaration);
    }
    ts.forEachChild(node, read);
  };
  for (const part of parts) read(part);
  return names;
}

function modulesOfWorkflows(file: string, graph = repositoryGraph()): string[] {
  const declarations = declarationsOf(graph.source(file));
  const workflows = [...declarations.values()].filter((declaration) => isMarked(declaration, "use workflow"));
  const used = namesUsedBy(workflows, declarations);
  return graph
    .references(file)
    .filter(({ names, typeOnly }) => !typeOnly && (!names.length || names.some(({ local }) => used.has(local ?? ""))))
    .flatMap(({ specifier }) => graph.resolve(file, specifier) ?? []);
}

// What a file runs when it is loaded or hands out: everything but its imports and the functions it keeps to itself.
function partsOnOffer(source: ts.SourceFile): ts.Node[] {
  const isFunction = (node?: ts.Node) => Boolean(node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node)));
  return source.statements.filter((statement) => {
    if (ts.isImportDeclaration(statement)) return false;
    if (ts.canHaveModifiers(statement) && statement.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword))
      return true;
    if (ts.isVariableStatement(statement))
      return !statement.declarationList.declarations.every(({ initializer }) => isFunction(initializer));
    return !ts.isFunctionDeclaration(statement);
  });
}

function hasStep(node: ts.Node): boolean {
  return isMarked(node, "use step") || Boolean(ts.forEachChild(node, hasStep));
}

// The graph as the bundle sees it: a file with steps loses the imports that only its steps use.
function graphOutsideSteps(graph: ModuleGraph): ModuleGraph {
  return {
    ...graph,
    references: (file) => {
      if (!graph.text(file).includes('"use step"') || !hasStep(graph.source(file))) return graph.references(file);
      const source = graph.source(file);
      const used = namesUsedBy(partsOnOffer(source), declarationsOf(source));
      return graph
        .references(file)
        .filter(({ names }) => !names.length || names.some(({ local }) => local === undefined || used.has(local)));
    },
  };
}

// Names every file on the way, so that a failure says where to cut it.
function chainToClient(file: string, graph = repositoryGraph()): string[] | null {
  const chain = reachedBy(
    serverGraph(modulesOfWorkflows(file, graph), { graph: graphOutsideSteps(graph) }),
    FORBIDDEN_MODULE,
  );
  return chain && [file, ...chain];
}

describe("workflow sandbox imports", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("no workflow reaches the generated prisma client through a value import", () => {
    const files = repoFiles(["workflows"], /\.ts$/).filter((file) => !isTestPath(file));
    const chains = files.flatMap((file) => chainToClient(file)?.join("\n  -> ") ?? []);

    expect(chains, chains.join("\n")).toEqual([]);
  });

  it("follows the agent turn into the modules it calls outside its steps", () => {
    const { files } = serverGraph(modulesOfWorkflows("workflows/agent-turn.ts"));

    expect([...files]).toEqual(
      expect.arrayContaining([
        "ee/agent-chat/agent-activity.ts",
        "ee/agent-chat/agent-approval-guard.ts",
        "ee/agent-chat/agent-durable-stream.ts",
        "ee/agent-chat/agent-failure-message.ts",
        "ee/agent-chat/agent-output-safety.ts",
        "ee/agent-chat/agent-provider-context.ts",
        "ee/agent-chat/agent-surface-policy.ts",
        "ee/agent-chat/agent-tool-navigation.ts",
        "ee/agent-chat/agent-turn-transcript.ts",
        "ee/agent-chat/gated-tools.ts",
        "ee/agent-chat/system-prompt.ts",
        "ee/routines/routine-trigger-doc.ts",
      ]),
    );
  });

  describe("on an example", () => {
    const example = (workflow: string) => ({
      "core/di.ts": 'import { Role } from "@/generated/prisma";\nexport const getRepo = () => Role;\n',
      "features/plan.ts": 'import type { Role } from "@/generated/prisma";\nexport const plan = () => 1;\n',
      "features/role.ts": 'import "./role-names";\nexport const role = () => 1;\n',
      "features/role-names.ts": 'export { Role } from "@/generated/prisma";\n',
      "features/steps.ts": [
        'import { role } from "@/features/role";',
        'export async function store() {\n  "use step";\n  return 1;\n}',
        "export const roleNow = () => role();",
      ].join("\n"),
      "features/only-steps.ts": [
        'import { getRepo } from "@/core/di";',
        "const load = () => getRepo();",
        'export async function keep() {\n  "use step";\n  return load();\n}',
      ].join("\n"),
      "generated/prisma/index.ts": "export const Role = {};\n",
      "workflows/turn.ts": [
        'import { getRepo } from "@/core/di";',
        'import { keep } from "@/features/only-steps";',
        'import { store } from "@/features/steps";',
        'import { plan } from "@/features/plan";',
        'import { role } from "@/features/role";',
        'async function save() {\n  "use step";\n  return [getRepo(), role()];\n}',
        workflow,
      ].join("\n"),
    });
    const chainOf = (calls: string, helper = "") => {
      const workflow = `${helper}export async function turn() {\n  "use workflow";\n  ${calls}\n}\n`;
      return chainToClient("workflows/turn.ts", fixtureGraph(example(workflow)));
    };

    it("lets a step use the client, and a workflow a module that takes only a type of it", () => {
      expect(chainOf("plan(); await save();")).toBeNull();
    });

    it("lets a step of another file use the client, also through a helper that only the step calls", () => {
      expect(chainOf("await keep();")).toBeNull();
    });

    it("reports what a file with a step uses outside of it", () => {
      expect(chainOf("await store();")).toEqual([
        "workflows/turn.ts",
        "features/steps.ts",
        "features/role.ts",
        "features/role-names.ts",
        "generated/prisma/index.ts",
      ]);
    });

    it.each([
      ["itself", "role();", ""],
      ["through a helper of its file", "now();", "const now = () => role();\n"],
    ])("reports a workflow that reaches it %s", (_, calls, helper) => {
      expect(chainOf(calls, helper)).toEqual([
        "workflows/turn.ts",
        "features/role.ts",
        "features/role-names.ts",
        "generated/prisma/index.ts",
      ]);
    });
  });
});
