import { existsSync } from "node:fs";
import { isAbsolute, join, posix, relative, sep } from "node:path";

import ts from "typescript";

import { REPO_ROOT, parseSource, readSourceText } from "./walk";

export const WHOLE_MODULE = "*";

/** What a module calls it (`default` and `WHOLE_MODULE` included) and what the file that takes it calls it. */
export type ImportedName = { name: string; local?: string };

export type ModuleReference = {
  /** The address as it is written; one that is put together keeps its `${…}`. */
  specifier: string;
  line: number;
  typeOnly: boolean;
  /** Fetched by `import()` when the code gets there, not together with the file. */
  lazy: boolean;
  /** Only what has a value: empty for types and for an import that just runs the module. */
  names: ImportedName[];
};

export type ModuleGraph = {
  text(file: string): string;
  source(file: string): ts.SourceFile;
  /** What the file takes from other modules, read from no more of its text than that needs. */
  references(file: string): ModuleReference[];
  resolve(file: string, specifier: string): string | undefined;
  exists(path: string): boolean;
};

const TSCONFIG = "tsconfig.json";
const FIXTURE_ROOT = "/fixture";
const MODULE_SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const TEST_SOURCE = /\.test\.(?:[cm]?[jt]s|[jt]sx)$/;
const DECLARATION = /\.d\.[cm]?ts$/;
const LOAD_CALL = /\b(?:import|require)\s*\(/;
const UP_TO_THE_LAST_ADDRESS =
  /^[^]*\b(?:from|import)(?:\s|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/|\/\/.*\n)*["'][^"'\n]*["']/;

/**
 * A TypeScript or JavaScript module that runs: with allowJs, TypeScript resolves and bundles a local .js file like a
 * .ts one, so a boundary check that followed only TypeScript could be bypassed through a JavaScript re-export.
 */
export function isModuleSource(file: string | undefined): file is string {
  return Boolean(file && MODULE_SOURCE.test(file) && !DECLARATION.test(file));
}

export function isTestFile(file: string): boolean {
  return file.split("/").includes("__tests__") || TEST_SOURCE.test(file);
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

/** The text of an address, with `${…}` for what is only known later; without any text of its own it is none. */
function addressOf(node: ts.Expression): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.getText().slice(1, -1);
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return undefined;
  const [left, right] = [addressOf(node.left), addressOf(node.right)];
  if (left === undefined && right === undefined) return undefined;
  return `${left ?? `\${${node.left.getText()}}`}${right ?? `\${${node.right.getText()}}`}`;
}

function loadsModule({ expression }: ts.CallExpression): boolean {
  return (
    expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(expression) && expression.text === "require")
  );
}

function importedNames({ importClause: clause }: ts.ImportDeclaration): ImportedName[] {
  const bindings = clause?.namedBindings;
  const own = clause?.name ? [{ name: "default", local: clause.name.text }] : [];
  if (!bindings) return own;
  if (ts.isNamespaceImport(bindings)) return [...own, { name: WHOLE_MODULE, local: bindings.name.text }];
  return [
    ...own,
    ...bindings.elements
      .filter((element) => !element.isTypeOnly)
      .map(({ name, propertyName }) => ({ name: (propertyName ?? name).text, local: name.text })),
  ];
}

function passedOnNames({ exportClause: clause }: ts.ExportDeclaration): ImportedName[] {
  if (!clause || !ts.isNamedExports(clause)) return [{ name: WHOLE_MODULE }];
  return clause.elements
    .filter((element) => !element.isTypeOnly)
    .map(({ name, propertyName }) => ({ name: (propertyName ?? name).text }));
}

function loadedNames(node: ts.CallExpression): ImportedName[] {
  const { parent } = ts.isAwaitExpression(node.parent) ? node.parent : node;
  if (!ts.isVariableDeclaration(parent) || !ts.isObjectBindingPattern(parent.name)) return [{ name: WHOLE_MODULE }];
  return parent.name.elements.map(({ dotDotDotToken, name, propertyName }) => ({
    name: dotDotDotToken ? WHOLE_MODULE : (propertyName ?? name).getText(),
    local: name.getText(),
  }));
}

export function moduleReferences(source: ts.SourceFile): ModuleReference[] {
  const found: ModuleReference[] = [];
  const loadsInside = LOAD_CALL.test(source.text);
  const add = (from: ts.Expression, names: ImportedName[], { typeOnly = false, lazy = false } = {}) => {
    const specifier = addressOf(from);
    if (specifier === undefined) return;
    const line = source.getLineAndCharacterOfPosition(from.getStart(source)).line + 1;
    found.push({ specifier, line, typeOnly, lazy, names: typeOnly ? [] : names });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier))
      add(node.moduleSpecifier, importedNames(node), { typeOnly: isTypeOnlyImport(node) });
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier))
      add(node.moduleSpecifier, passedOnNames(node), { typeOnly: isTypeOnlyExport(node) });
    else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    )
      add(node.moduleReference.expression, [{ name: WHOLE_MODULE, local: node.name.text }], {
        typeOnly: node.isTypeOnly,
      });
    else if (ts.isCallExpression(node) && loadsModule(node) && node.arguments[0])
      add(node.arguments[0], loadedNames(node), { lazy: node.expression.kind === ts.SyntaxKind.ImportKeyword });
    else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    )
      add(node.argument.literal, [], { typeOnly: true });
    if (loadsInside || node === source || ts.isModuleDeclaration(node) || ts.isModuleBlock(node))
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

/** The path in the repository that a specifier names, also when no module stands there, as with a style sheet. */
export function targetOf(graph: ModuleGraph, file: string, specifier: string): string | undefined {
  const resolved = graph.resolve(file, specifier);
  if (resolved) return resolved;
  if (specifier.startsWith("@/")) return specifier.slice(2);
  if (specifier.startsWith(".")) return posix.join(posix.dirname(file), specifier);
  return graph.exists(specifier) ? specifier : undefined;
}

/** The modules of the repository that a file loads at run time, with itself or later. */
export function runtimeTargets(graph: ModuleGraph, file: string): string[] {
  return graph
    .references(file)
    .filter(({ typeOnly }) => !typeOnly)
    .map(({ specifier }) => graph.resolve(file, specifier))
    .filter(isModuleSource);
}

/** Every place in the files that names a module. */
export function referencesTo(
  specifier: RegExp,
  files: readonly string[],
  graph = repositoryGraph(),
): (ModuleReference & { file: string })[] {
  return files.flatMap((file) =>
    graph
      .references(file)
      .filter((reference) => specifier.test(reference.specifier))
      .map((reference) => ({ file, ...reference })),
  );
}

/**
 * Below its statements a file names a module only with `import()` or `require()`. Without one of those, the text behind
 * the last `from "…"` or `import "…"` names none, and for most files the part before it is a few lines.
 */
function partWithModules(text: string): string {
  return LOAD_CALL.test(text) ? text : (UP_TO_THE_LAST_ADDRESS.exec(text)?.[0] ?? "");
}

function referenceReader(text: ModuleGraph["text"]): ModuleGraph["references"] {
  const read = new Map<string, ModuleReference[]>();
  return (file) => {
    const known = read.get(file);
    if (known) return known;
    const references = moduleReferences(parseSource(posix.join("references", file), partWithModules(text(file))));
    read.set(file, references);
    return references;
  };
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
  const aliases = Object.keys(options.paths ?? {}).map((path) => path.replace(/\*$/, ""));
  return (file, specifier) => {
    const isAlias = aliases.some((alias) => specifier.startsWith(alias));
    const key = isAlias ? specifier : `${posix.dirname(file)}\n${specifier}`;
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
    text: (file) => readSourceText(file),
    source: (file) => parseSource(file),
    references: referenceReader(readSourceText),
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
  const text = (file: string) => {
    if (files[file] === undefined) throw new Error(`no fixture source for ${file}`);
    return files[file];
  };
  return {
    text,
    source: (file) => parseSource(posix.join(FIXTURE_ROOT, file), text(file)),
    references: referenceReader(text),
    resolve: createResolver(FIXTURE_ROOT, host),
    exists: (path) => texts.has(posix.join(FIXTURE_ROOT, path)) || isDirectory(posix.join(FIXTURE_ROOT, path)),
  };
}
