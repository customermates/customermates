import { readFileSync } from "node:fs";
import { relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, isTestPath, repoFiles, walkFiles } from "./walk";
import { errorClasses, introducedErrorClasses, type SourceFile } from "./error-subclass-introduction";
import { listBaseFiles, readBaseSource } from "./review-base";
import { problemsOf } from "./rules/finding";
import {
  interactorDecoratorFindings,
  interactorEntryFindings,
  thrownFailureFindings,
} from "./rules/interactor-contract";

const SOURCE_ROOTS = ["core", "features", "ee"];
const ENTRY_ROOTS = ["features", "ee"];
const ENTRY_DECORATORS = ["TenantInteractor", "SystemInteractor", "OperatorInteractor", "OperatorReadInteractor"];
const UNDECORATED_ALLOWLIST = new Map([
  [
    "ee/operator/get/get-operator-console-visibility.interactor.ts",
    "tells every member whether the operator console is theirs to see, so there is nobody to refuse",
  ],
]);
const ACCESS_ERROR_CONSTRUCTORS = new Set([
  "AuthError",
  "ForbiddenError",
  "DemoModeError",
]);
const ACCESS_ERROR_ROOTS = [...SOURCE_ROOTS, "app", "components", "workflows"];
const ACCESS_ERROR_OWNER_FILES = new Set([
  "app/api/v1/runner/admit-runner.ts",
  "core/decorators/system-interactor.decorator.ts",
  "core/decorators/tenant-interactor.decorator.ts",
  "ee/operator/operator-access.service.ts",
  "features/user/user.service.ts",
]);
const CLIENT_ACCESS_ERROR_ALLOWLIST = new Map([
  [
    "app/[locale]/(protected)/w/[workspace]/inbox/components/messaging-threads.store.ts",
    "the inbox store throws a ForbiddenError to show the access toast; it should read a typed result instead",
  ],
  [
    "app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connected-accounts.store.ts",
    "the connected accounts store throws a ForbiddenError to show the access toast; it should read a typed result instead",
  ],
]);
const FEATURE_ERROR_ROOTS = ["app", "components", "ee", "features", "workflows"];
const LEGACY_MCP_FAILURE_IDENTIFIERS = new Set([
  "customErrorMessage",
  "validationError",
  "VALIDATION_ERROR_PREFIX",
]);

function sourceFiles() {
  return SOURCE_ROOTS.flatMap((root) =>
    walkFiles(
      `${REPO_ROOT}/${root}`,
      (path) => path.endsWith(".ts") && !path.includes("/__tests__/"),
    ),
  );
}

function parse(path: string) {
  return ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
}

const interactorFiles = (roots = SOURCE_ROOTS) =>
  repoFiles(roots, /\.interactor\.ts$/).filter((file) => !isTestPath(file));

function accessErrorSourceFiles() {
  return ACCESS_ERROR_ROOTS.flatMap((root) =>
    walkFiles(`${REPO_ROOT}/${root}`, (path) => /\.tsx?$/.test(path) && !path.includes("/__tests__/")),
  );
}

describe("interactor error contract", () => {
  it("keeps access AppError construction inside access infrastructure", () => {
    const violations: string[] = [];
    const constructingFiles = new Set<string>();
    for (const path of accessErrorSourceFiles()) {
      const kind = path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
      const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, kind);
      const fileName = relative(REPO_ROOT, path);
      const visit = (node: ts.Node) => {
        if (
          ts.isNewExpression(node) &&
          ts.isIdentifier(node.expression) &&
          ACCESS_ERROR_CONSTRUCTORS.has(node.expression.text)
        ) {
          constructingFiles.add(fileName);
          if (!ACCESS_ERROR_OWNER_FILES.has(fileName) && !CLIENT_ACCESS_ERROR_ALLOWLIST.has(fileName)) {
            const line =
              file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
            violations.push(
              `${fileName}:${line} constructs ${node.expression.text}`,
            );
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
    expect(violations).toEqual([]);
    expect([...CLIENT_ACCESS_ERROR_ALLOWLIST.keys()].filter((file) => !constructingFiles.has(file))).toEqual([]);
  }, REPO_SCAN_TIMEOUT_MS);

  it("says on every interactor who may call it, with exactly one decorator and one method", () => {
    const findings = interactorFiles(ENTRY_ROOTS).flatMap((file) => interactorEntryFindings(file, ENTRY_DECORATORS));
    const undecorated = new Set(findings.map(({ place }) => place));

    expect(problemsOf(findings.filter(({ place }) => !UNDECORATED_ALLOWLIST.has(place)))).toEqual([]);
    expect([...UNDECORATED_ALLOWLIST.keys()].filter((file) => !undecorated.has(file))).toEqual([]);
  });

  it("requires tenant interactors to return expected failures instead of throwing them", () => {
    const files = interactorFiles();
    const rule = { entryDecorators: ["TenantInteractor"], helpers: ["unwindFailure"] };
    expect(files).not.toEqual([]);
    expect(problemsOf(files.flatMap((file) => thrownFailureFindings(file, rule)))).toEqual([]);
  });

  it("runs output validation inside explicit transactions and never mixes @Validate with @Enforce", () => {
    expect(problemsOf(interactorFiles().flatMap((file) => interactorDecoratorFindings(file)))).toEqual([]);
  });

  it("classifies every id validator's not-found code as not_found", async () => {
    const { interactorFailureKind, interactorFailureStatus, createZodError } = await import(
      "@/core/validation/validation.utils"
    );
    const violations: string[] = [];
    for (const path of walkFiles(
      `${REPO_ROOT}/core/validation/validators`,
      (file) => file.endsWith(".interactor.ts") && !file.includes("/__tests__/"),
    )) {
      const source = readFileSync(path, "utf8");
      for (const [, code] of source.matchAll(/CustomErrorCode\.(\w+)\s*\)/g)) {
        const error = createZodError("missing", ["ids"], { error: code });
        if (interactorFailureKind(error) !== "not_found" || interactorFailureStatus(error) !== 404)
          violations.push(`${relative(REPO_ROOT, path)} produces ${code}, which classifies as ${interactorFailureKind(error)}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("introduces no Error subclass in feature code since the review base", () => {
    const isFeatureSource = (path: string) => /\.tsx?$/.test(path) && !path.includes("/__tests__/");
    const head: SourceFile[] = FEATURE_ERROR_ROOTS.flatMap((root) =>
      walkFiles(`${REPO_ROOT}/${root}`, isFeatureSource),
    ).map((path) => ({ path: relative(REPO_ROOT, path), source: readFileSync(path, "utf8") }));
    const classes = errorClasses(head);
    expect(classes.length, "the detector should still see the pre-existing Error subclasses").toBeGreaterThan(0);
    expect(
      introducedErrorClasses(classes, readBaseSource, () =>
        FEATURE_ERROR_ROOTS.flatMap((root) => listBaseFiles(root)).filter(isFeatureSource),
      ),
      "Return a typed failure instead of adding an Error subclass",
    ).toEqual([]);
  }, REPO_SCAN_TIMEOUT_MS);

  describe("Error subclass introduction fixtures", () => {
    const base: Record<string, string> = {
      "ee/a/limits.ts": "export class LimitError extends Error {}",
      "ee/b/old-place.ts": "export class MovedError extends Error {}",
      "ee/c/remote.ts": "export class RemoteError extends TypeError {}",
    };
    const introduced = (files: SourceFile[]) =>
      introducedErrorClasses(
        errorClasses(files),
        (path) => base[path],
        () => Object.keys(base),
      );

    it("accepts unchanged classes and verified relocations", () => {
      expect(introduced([{ path: "ee/a/limits.ts", source: base["ee/a/limits.ts"] }])).toEqual([]);
      expect(introduced([{ path: "ee/b/new-place.ts", source: "export class MovedError extends Error {}" }])).toEqual([]);
    });

    it("rejects a new class in an existing file and a relocation that changes its parent", () => {
      expect(
        introduced([
          { path: "ee/a/limits.ts", source: `${base["ee/a/limits.ts"]}\nexport class QuotaError extends Error {}` },
        ]),
      ).toEqual(["ee/a/limits.ts:QuotaError extends Error"]);
      expect(introduced([{ path: "ee/c/moved.ts", source: "export class RemoteError extends Error {}" }])).toEqual([
        "ee/c/moved.ts:RemoteError extends Error",
      ]);
    });

    it("rejects aliases, class expressions and indirect inheritance", () => {
      expect(introduced([{ path: "ee/d/alias.ts", source: "const Base = Error;\nexport class Hidden extends Base {}" }])).toEqual([
        "ee/d/alias.ts:Hidden extends Error",
      ]);
      expect(introduced([{ path: "ee/d/expression.ts", source: "export const Anonymous = class extends Error {};" }])).toEqual([
        "ee/d/expression.ts:Anonymous extends Error",
      ]);
      expect(
        introduced([
          { path: "ee/a/limits.ts", source: base["ee/a/limits.ts"] },
          {
            path: "ee/d/indirect.ts",
            source: 'import { LimitError as Upstream } from "../a/limits";\nexport class Wrapped extends Upstream {}',
          },
        ]),
      ).toEqual(["ee/d/indirect.ts:Wrapped extends LimitError"]);
    });
  });

  it("keeps terminal MCP failures structured", () => {
    const violations: string[] = [];
    for (const path of sourceFiles().filter((file) => file.endsWith(".mcp-tools.ts"))) {
      const file = parse(path);
      const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && LEGACY_MCP_FAILURE_IDENTIFIERS.has(node.text)) {
          const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
          violations.push(`${relative(REPO_ROOT, path)}:${line} uses ${node.text}`);
        }
        if (ts.isStringLiteralLike(node) && node.text.includes("Validation error:")) {
          const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
          violations.push(`${relative(REPO_ROOT, path)}:${line} embeds a legacy validation result`);
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
    expect(violations).toEqual([]);
  });
});
