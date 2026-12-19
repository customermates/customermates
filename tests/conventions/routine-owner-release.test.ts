import { readFileSync } from "node:fs";
import { relative } from "node:path";

import { describe, expect, it } from "vitest";

import { AUTOMATION_DISABLED_REASON_OWNER_INACTIVE } from "@/features/automation-rules/automation-disabled-reason";

import { REPO_ROOT, walkFiles } from "./walk";

// A routine may only run as an active owner. That invariant used to be a plpgsql BEFORE trigger on
// "User", which caught every write including ones the application never made. It now lives in
// ReleaseOwnerRoutinesInteractor, so it only holds where an interactor calls it. These two lists are
// the price of that move: a new way to take a user off active status has to appear here, and has to
// release the owner's routines, or the invariant silently stops holding.
const USER_STATUS_WRITERS = ["features/user/prisma-user.repository.ts"];

const RELEASE_CALLERS = [
  "ee/lifecycle/deactivate-users-after-subscription-grace-period.interactor.ts",
  "ee/operator/update-operator-user-status.interactor.ts",
  "features/user/upsert/admin-update-user-details.interactor.ts",
  "features/workspace/workspace-departure.service.ts",
];

const USER_WRITE = /\.user\.(?:update|updateMany|updateManyAndReturn|upsert)\(|\bUPDATE\s+"User"/;
const STATUS_FIELD = /\bstatus\s*:|"status"/;

function writesUserStatus(text: string) {
  return USER_WRITE.test(text) && STATUS_FIELD.test(text);
}

function productionFiles() {
  return walkFiles(REPO_ROOT, (path) => {
    if (!path.endsWith(".ts") || path.endsWith(".d.ts")) return false;
    const repoPath = relative(REPO_ROOT, path);
    return (
      !repoPath.includes("/__tests__/") &&
      !repoPath.startsWith("tests/") &&
      !repoPath.startsWith("scripts/") &&
      !repoPath.startsWith("prisma/seeds/") &&
      !repoPath.includes(".test.")
    );
  });
}

describe("routine owner release", () => {
  it("knows every production site that writes a user status", () => {
    const found = productionFiles()
      .filter((path) => writesUserStatus(readFileSync(path, "utf8")))
      .map((path) => relative(REPO_ROOT, path))
      .sort();

    expect(found).toEqual([...USER_STATUS_WRITERS].sort());
  });

  it("recognizes a user status write however it is spelled", () => {
    const writes = [
      "await this.prisma.user.upsert({ where, create, update: { status: UserStatus.inactive } });",
      "const data = { status: next };\nawait tx.user.updateManyAndReturn({ where, data });",
      `await this.prisma.user.update({ where, data: { ${"a".repeat(700)}, status } , status: next });`,
      'await tx.$executeRaw`UPDATE "User" SET "status" = ${next} WHERE "id" = ${id}`;',
    ];

    expect(writes.filter((text) => !writesUserStatus(text))).toEqual([]);
    expect(writesUserStatus("await this.prisma.user.update({ where, data: { firstName } });")).toBe(false);
  });

  it("releases the owner's routines from every interactor that can take a user off active", () => {
    const found = productionFiles()
      .filter((path) => readFileSync(path, "utf8").includes("releaseOwnerRoutines.invoke("))
      .map((path) => relative(REPO_ROOT, path))
      .sort();

    expect(found).toEqual([...RELEASE_CALLERS].sort());
  });

  it("keeps the release reason the same one the routine list renders", () => {
    const interactor = readFileSync(`${REPO_ROOT}/ee/routines/prisma-routine.repository.ts`, "utf8");

    expect(interactor).toContain("disabledReason: ROUTINE_DISABLED_REASON_OWNER_UNAVAILABLE");
  });

  it("switches off the owner's automation rules in the same release, with the reason the rule list renders", () => {
    const release = readFileSync(`${REPO_ROOT}/ee/routines/release-owner-routines.interactor.ts`, "utf8");
    const english = JSON.parse(readFileSync(`${REPO_ROOT}/i18n/locales/en.json`, "utf8")) as {
      AutomationRules: { disabledReason: Record<string, string> };
    };

    expect(release).toContain("this.rules.disableOwnerRulesUnscoped(");
    expect(release).toContain("AUTOMATION_DISABLED_REASON_OWNER_INACTIVE");
    expect(Object.keys(english.AutomationRules.disabledReason)).toContain(AUTOMATION_DISABLED_REASON_OWNER_INACTIVE);
  });

  it("pauses the owner's webhooks in the same release", () => {
    const release = readFileSync(`${REPO_ROOT}/ee/routines/release-owner-routines.interactor.ts`, "utf8");

    expect(release).toContain("this.webhooks.pauseOwnedBy(");
  });
});
