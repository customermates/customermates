import { existsSync } from "node:fs";
import { isAbsolute, join, posix, relative, sep } from "node:path";

import ts from "typescript";

import { REPO_ROOT, parseSource, readSourceText } from "./walk";

export type ModuleReference = { specifier: string; typeOnly: boolean };

export type ModuleGraph = {
  source(file: string): ts.SourceFile;
  resolve(file: string, specifier: string): string | undefined;
  exists(path: string): boolean;
};

const TSCONFIG = "tsconfig.json";
const FIXTURE_ROOT = "/fixture";
const MODULE_SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const DECLARATION = /\.d\.[cm]?ts$/;

/**
 * A TypeScript or JavaScript module that runs: with allowJs, TypeScript resolves and bundles a local .js file like a
 * .ts one, so a boundary check that followed only TypeScript could be bypassed through a JavaScript re-export.
 */
export function isModuleSource(file: string | undefined): file is string {
  return Boolean(file && MODULE_SOURCE.test(file) && !DECLARATION.test(file));
}

function scriptKind(file: string): ts.ScriptKind {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) return false;
  return (
    clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((element) => element.isTypeOnly)
  );
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  if (!clause || !ts.isNamedExports(clause)) return false;
  return clause.elements.length > 0 && clause.elements.every((element) => element.isTypeOnly);
}

function loadedSpecifier(node: ts.CallExpression): string | undefined {
  const loads =
    node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node.expression) && node.expression.text === "require");
  const [argument] = node.arguments;
  return loads && argument && ts.isStringLiteralLike(argument) ? argument.text : undefined;
}

export function moduleReferences(source: ts.SourceFile): ModuleReference[] {
  const found: ModuleReference[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier))
      found.push({ specifier: node.moduleSpecifier.text, typeOnly: isTypeOnlyImport(node) });
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier))
      found.push({ specifier: node.moduleSpecifier.text, typeOnly: isTypeOnlyExport(node) });
    else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    )
      found.push({ specifier: node.moduleReference.expression.text, typeOnly: node.isTypeOnly });
    else if (ts.isCallExpression(node) && loadedSpecifier(node) !== undefined)
      found.push({ specifier: loadedSpecifier(node)!, typeOnly: false });
    else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    )
      found.push({ specifier: node.argument.literal.text, typeOnly: true });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export function runtimeSpecifiers(source: ts.SourceFile): string[] {
  return moduleReferences(source)
    .filter((reference) => !reference.typeOnly)
    .map((reference) => reference.specifier);
}

function projectCompilerOptions(root: string): ts.CompilerOptions {
  const { config, error } = ts.readConfigFile(join(REPO_ROOT, TSCONFIG), ts.sys.readFile);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  const host: ts.ParseConfigHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: () => [],
  };
  return ts.parseJsonConfigFileContent(config, host, root, undefined, join(root, TSCONFIG)).options;
}

function rootPath(root: string, path: string): string | undefined {
  const inside = relative(root, path).split(sep).join("/");
  return inside && !inside.startsWith("..") && !isAbsolute(inside) ? inside : undefined;
}

function createResolver(root: string, host: ts.ModuleResolutionHost): ModuleGraph["resolve"] {
  const options = projectCompilerOptions(root);
  const cache = ts.createModuleResolutionCache(root, (name) => name, options);
  const resolved = new Map<string, string | undefined>();
  return (file, specifier) => {
    const key = `${posix.dirname(file)}\n${specifier}`;
    if (resolved.has(key)) return resolved.get(key);
    const { resolvedModule } = ts.resolveModuleName(specifier, join(root, file), options, host, cache);
    const target =
      resolvedModule && !resolvedModule.isExternalLibraryImport
        ? rootPath(root, resolvedModule.resolvedFileName)
        : undefined;
    resolved.set(key, target);
    return target;
  };
}

let repository: ModuleGraph | undefined;

export function repositoryGraph(): ModuleGraph {
  repository ??= {
    source: (file) => parseSource(file, readSourceText(join(REPO_ROOT, file)), scriptKind(file)),
    resolve: createResolver(REPO_ROOT, ts.sys),
    exists: (path) => existsSync(join(REPO_ROOT, path)),
  };
  return repository;
}

export function fixtureGraph(files: Readonly<Record<string, string>>): ModuleGraph {
  const texts = new Map(Object.entries(files).map(([file, text]) => [posix.join(FIXTURE_ROOT, file), text]));
  const isDirectory = (path: string) =>
    [...texts.keys()].some((file) => file.startsWith(`${path.replace(/\/$/, "")}/`));
  const host: ts.ModuleResolutionHost = {
    fileExists: (path) => texts.has(path),
    readFile: (path) => texts.get(path),
    directoryExists: isDirectory,
  };
  return {
    source: (file) => {
      const text = files[file];
      if (text === undefined) throw new Error(`no fixture source for ${file}`);
      return parseSource(posix.join(FIXTURE_ROOT, file), text, scriptKind(file));
    },
    resolve: createResolver(FIXTURE_ROOT, host),
    exists: (path) => texts.has(posix.join(FIXTURE_ROOT, path)) || isDirectory(posix.join(FIXTURE_ROOT, path)),
  };
}
