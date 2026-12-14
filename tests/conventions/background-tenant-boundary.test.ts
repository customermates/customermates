import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, parseSource, readSourceText, walkFiles } from "./walk";

const TENANT_CONTEXT_MODULE = /(^|\/)tenant-context$/;
const BACKGROUND_TENANT_MODULE = /(^|\/)background-tenant$/;

const AUTHENTICATED_TENANT_ENTRYPOINTS = [
  "app/[locale]/(protected)/onboarding/wizard/page.tsx",
  "app/[locale]/(protected)/w/[workspace]/test/error/actions.ts",
  "core/data-view/view-owner-context.ts",
  "core/decorators/background-tenant.ts",
  "core/decorators/tenant-interactor.decorator.ts",
  "ee/workspace-setup/start-agent-workspace-setup.interactor.ts",
  "features/acquisition/withdraw-ad-attribution.interactor.ts",
  "features/onboarding-funnel/apply-onboarding-playbook.interactor.ts",
  "features/onboarding-funnel/record-discovery-answer.interactor.ts",
  "features/onboarding-funnel/select-onboarding-job.interactor.ts",
  "features/onboarding-wizard/complete-onboarding-setup-step.interactor.ts",
  "features/onboarding-wizard/complete-onboarding-wizard.interactor.ts",
  "features/onboarding-wizard/get-onboarding-wizard-progress.interactor.ts",
  "features/onboarding-wizard/save-onboarding-wizard-progress.interactor.ts",
  "features/auth/route-guard.service.ts",
  "features/user/register/register-user.interactor.ts",
  "features/workspace/create-workspace.interactor.ts",
  "features/workspace/join-workspace.interactor.ts",
  "features/workspace/leave-inactive-workspace.interactor.ts",
  "features/workspace/withdraw-workspace-request.interactor.ts",
];

const TENANT_ENTRYPOINTS = AUTHENTICATED_TENANT_ENTRYPOINTS;

const UNAUTHENTICATED_TENANT_EXCEPTIONS = new Map([
  [
    "scripts/record-scale-engine-local.ts",
    "local benchmark that runs the record engine as a seeded user against a local database; never deployed",
  ],
]);

const BACKGROUND_TENANT_DEFINITION = "core/decorators/background-tenant.ts";
const BACKGROUND_TENANT_CALLER_PREFIX = "workflows/";

const TOKEN_VERIFIED_STORED_USER_ENTRYPOINTS = [
  "core/network/public-tenant.ts",
  "features/planner/calendar-subscription-tenant.ts",
  "features/record-files/record-file-grant-tenant.ts",
];

function isTestPath(path: string) {
  return path.includes("__tests__") || path.startsWith("tests/");
}

function sourceFiles() {
  return walkFiles(REPO_ROOT, (path) => /\.(ts|tsx)$/.test(path))
    .map((path) => relative(REPO_ROOT, path))
    .filter((file) => /^(app|components|features|ee|core|workflows|scripts)\//.test(file))
    .filter((file) => !isTestPath(file));
}

const WHOLE_MODULE = "*";

function dynamicImportNames(call: ts.CallExpression) {
  const awaited = ts.isAwaitExpression(call.parent) ? call.parent : undefined;
  const declaration = awaited && ts.isVariableDeclaration(awaited.parent) ? awaited.parent : undefined;
  if (!declaration || !ts.isObjectBindingPattern(declaration.name)) return [WHOLE_MODULE];
  return declaration.name.elements.map((element) => (element.propertyName ?? element.name).getText());
}

function valueImportsOf(file: string) {
  const path = join(REPO_ROOT, file);
  const source = parseSource(path, readSourceText(path), ts.ScriptKind.TS);
  const found: { specifier: string; name: string; line: number }[] = [];
  const lineOf = (node: ts.Node) => ts.getLineAndCharacterOfPosition(source, node.getStart(source)).line + 1;

  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
      if (statement.isTypeOnly) continue;
      const specifier = statement.moduleSpecifier.text;
      const clause = statement.exportClause;
      const names =
        clause && ts.isNamedExports(clause)
          ? clause.elements.filter((element) => !element.isTypeOnly).map((element) => (element.propertyName ?? element.name).text)
          : [WHOLE_MODULE];
      for (const name of names) found.push({ specifier, name, line: lineOf(statement.moduleSpecifier) });
      continue;
    }

    if (!ts.isImportDeclaration(statement)) continue;

    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    if (!clause.namedBindings || !ts.isStringLiteral(statement.moduleSpecifier)) continue;

    const specifier = statement.moduleSpecifier.text;
    const line = lineOf(statement.moduleSpecifier);

    if (ts.isNamespaceImport(clause.namedBindings)) {
      found.push({ specifier, name: WHOLE_MODULE, line });
      continue;
    }

    for (const element of clause.namedBindings.elements) {
      if (element.isTypeOnly) continue;
      found.push({ specifier, name: (element.propertyName ?? element.name).text, line });
    }
  }

  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    )
      for (const name of dynamicImportNames(node))
        found.push({ specifier: node.arguments[0].text, name, line: lineOf(node) });
    ts.forEachChild(node, visit);
  };
  visit(source);

  return found;
}

function importersOf(modulePattern: RegExp, symbol: string) {
  return sourceFiles().filter((file) =>
    valueImportsOf(file).some(
      (entry) => modulePattern.test(entry.specifier) && (entry.name === symbol || entry.name === WHOLE_MODULE),
    ),
  );
}

describe("background tenant boundary", () => {
  it(
    "only authenticated entrypoints assume a tenant identity",
    () => {
      const violations = importersOf(TENANT_CONTEXT_MODULE, "runWithTenant")
        .filter((file) => !TENANT_ENTRYPOINTS.includes(file) && !UNAUTHENTICATED_TENANT_EXCEPTIONS.has(file))
        .map(
          (file) =>
            `${file} value-imports runWithTenant. Assuming a tenant identity is limited to entrypoints that derive the user from an authenticated source; load a user by id only through runAsBackgroundTenant.`,
        );

      expect(violations, violations.join("\n")).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it(
    "only workflows act as a background tenant",
    () => {
      const violations = importersOf(BACKGROUND_TENANT_MODULE, "runAsBackgroundTenant")
        .filter((file) => file !== BACKGROUND_TENANT_DEFINITION)
        .filter((file) => !file.startsWith(BACKGROUND_TENANT_CALLER_PREFIX))
        .map((file) => `${file} value-imports runAsBackgroundTenant outside ${BACKGROUND_TENANT_CALLER_PREFIX}`);

      expect(violations, violations.join("\n")).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it(
    "runs as a stored user only behind a verified link or subscription token",
    () => {
      expect(importersOf(BACKGROUND_TENANT_MODULE, "runAsStoredUser").sort()).toEqual(
        TOKEN_VERIFIED_STORED_USER_ENTRYPOINTS,
      );
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it(
    "sees the identity-assuming surface it is meant to guard",
    () => {
      expect(sourceFiles().length).toBeGreaterThan(100);
      expect(importersOf(TENANT_CONTEXT_MODULE, "runWithTenant").sort()).toEqual(
        [...TENANT_ENTRYPOINTS, ...UNAUTHENTICATED_TENANT_EXCEPTIONS.keys()].sort(),
      );
      expect(valueImportsOf(BACKGROUND_TENANT_DEFINITION).some((entry) => entry.name === "runWithTenant")).toBe(true);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("sees a dynamic import of a tenant module", () => {
    expect(
      valueImportsOf("scripts/record-scale-engine-local.ts").some(
        (entry) => TENANT_CONTEXT_MODULE.test(entry.specifier) && entry.name === WHOLE_MODULE,
      ),
    ).toBe(true);
  });
});
