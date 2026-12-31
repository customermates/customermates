import { execFileSync } from "node:child_process";

import { describe, expect, it } from "vitest";

import { MutateRecordSchema } from "@/features/records/record-query.schema";

describe("the passkey confirmation of a record change", () => {
  it.each([
    ["getMutateRecordInAppInteractor", "app/[locale]/(protected)/w/[workspace]/records/actions.ts"],
    ["getScheduleMeetingInAppInteractor", "app/[locale]/(protected)/w/[workspace]/calendar/schedule-actions.ts"],
  ])("reaches %s only from a server action of the app, never from the API, a tool or an automation", (name, action) => {
    const callers = execFileSync("git", ["grep", "--untracked", "-l", name, "--", "*.ts", "*.tsx"], {
      encoding: "utf8",
    })
      .trim()
      .split("\n")
      .filter((path) => !path.includes("__tests__") && !path.startsWith("tests/"));

    expect(callers.sort()).toEqual([action, "core/di.ts"]);
  });

  it("is not part of what a caller can send with a record change", () => {
    const change = {
      mutation: { action: "create", typeId: crypto.randomUUID(), fields: [] },
      expectedRevision: 1,
      idempotencyKey: crypto.randomUUID(),
    };

    expect(MutateRecordSchema.safeParse(change).success).toBe(true);
    expect(MutateRecordSchema.safeParse({ ...change, confirmation: { at: new Date().toISOString() } }).success).toBe(
      false,
    );
  });
});
