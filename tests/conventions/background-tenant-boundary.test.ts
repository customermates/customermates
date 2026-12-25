import { describe, expect, it } from "vitest";

import { WHOLE_MODULE, fixtureGraph, referencesTo, repositoryGraph } from "./module-graph";
import { REPO_SCAN_TIMEOUT_MS, isTestPath, repoFiles } from "./walk";

const TENANT_CONTEXT_MODULE = /(^|\/)tenant-context$/;
const BACKGROUND_TENANT_MODULE = /(^|\/)background-tenant$/;

const AUTHENTICATED_TENANT_ENTRYPOINTS = [
  "app/[locale]/(protected)/onboarding/wizard/page.tsx",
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

const sourceFiles = repoFiles(
  ["app", "components", "features", "ee", "core", "workflows", "scripts"],
  /\.tsx?$/,
).filter((file) => !isTestPath(file));

/** The files that take a function of a module at run time, by its name or together with everything else in there. */
function importersOf(module: RegExp, name: string, files = sourceFiles, graph = repositoryGraph()): string[] {
  const found = referencesTo(module, files, graph).filter(({ names }) =>
    names.some((taken) => taken.name === name || taken.name === WHOLE_MODULE),
  );
  return [...new Set(found.map(({ file }) => file))].sort();
}

describe("background tenant boundary", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("only authenticated entrypoints assume a tenant identity", () => {
    expect(
      importersOf(TENANT_CONTEXT_MODULE, "runWithTenant"),
      "Assuming a tenant identity is limited to entrypoints that derive the user from an authenticated source; load a user by id only through runAsBackgroundTenant.",
    ).toEqual([...AUTHENTICATED_TENANT_ENTRYPOINTS, ...UNAUTHENTICATED_TENANT_EXCEPTIONS.keys()].sort());
  });

  it("only workflows act as a background tenant", () => {
    const callers = importersOf(BACKGROUND_TENANT_MODULE, "runAsBackgroundTenant");
    const others = callers.filter(
      (file) => file !== BACKGROUND_TENANT_DEFINITION && !file.startsWith(BACKGROUND_TENANT_CALLER_PREFIX),
    );

    expect(callers).not.toEqual([]);
    expect(others, `these files call runAsBackgroundTenant outside ${BACKGROUND_TENANT_CALLER_PREFIX}`).toEqual([]);
  });

  it("runs as a stored user only behind a verified link or subscription token", () => {
    expect(importersOf(BACKGROUND_TENANT_MODULE, "runAsStoredUser")).toEqual(TOKEN_VERIFIED_STORED_USER_ENTRYPOINTS);
  });

  it("sees every way to take the function and lets types and other functions pass", () => {
    const files = {
      "features/by-name.ts": 'import { runWithTenant as run } from "@/core/decorators/tenant-context";\n',
      "features/later.ts": 'const { runWithTenant } = await import("@/core/decorators/tenant-context");\n',
      "features/later-whole.ts": 'const tenant = await import("./tenant-context");\n',
      "features/other.ts": 'import { getTenantUser } from "@/core/decorators/tenant-context";\n',
      "features/passed-on.ts": 'export { runWithTenant } from "../core/decorators/tenant-context";\n',
      "features/type.ts": 'import type { runWithTenant } from "@/core/decorators/tenant-context";\n',
      "features/whole.ts": 'import * as tenant from "@/core/decorators/tenant-context";\n',
    };

    expect(importersOf(TENANT_CONTEXT_MODULE, "runWithTenant", Object.keys(files), fixtureGraph(files))).toEqual([
      "features/by-name.ts",
      "features/later-whole.ts",
      "features/later.ts",
      "features/passed-on.ts",
      "features/whole.ts",
    ]);
  });
});
