import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = (await import("@/i18n/locales/en.json")).default;
  return {
    getTranslations: (namespace: string) =>
      Promise.resolve(createTranslator({ locale: "en", messages, namespace: namespace as "Common" })),
  };
});

import { fail, failConflict } from "../interactor-failure-server";
import { CustomErrorCode } from "../validation.types";

async function messageOf(failure: ReturnType<typeof fail>) {
  const result = await failure;
  return result.error.issues[0]?.message ?? "";
}

describe("failure messages", () => {
  it.each([
    [1, "one person"],
    [3, "3 people"],
  ])("formats the plural in the Free member limit for a limit of %i", async (limit, people) => {
    const message = await messageOf(
      failConflict(CustomErrorCode.planMemberLimitReached, ["status"], { limit, price: "€12" }),
    );

    expect(message).toBe(
      `The Free plan includes ${people} per workspace, counting pending join requests. Teams start on Starter (€12 per user per month).`,
    );
  });

  it("keeps the stored values next to the formatted message", async () => {
    const result = await failConflict(CustomErrorCode.planMemberLimitReached, ["status"], { limit: 1, price: "€12" });

    expect(result.error.issues[0]).toMatchObject({
      path: ["status"],
      params: { limit: 1, price: "€12", error: CustomErrorCode.planMemberLimitReached, kind: "conflict" },
    });
  });

  it.each([
    [1, "One existing record has no value in Stage."],
    [4, "4 existing records have no value in Stage."],
  ])("formats the count of records without a value for %i records", async (count, start) => {
    const message = await messageOf(
      fail(CustomErrorCode.recordFieldRequiredMissingValues, [], { field: "Stage", count }),
    );

    expect(message.startsWith(start)).toBe(true);
    expect(message).not.toContain("{");
  });

  it("still fills simple placeholders", async () => {
    expect(await messageOf(fail(CustomErrorCode.recordValueRequired, [], { field: "Name" }))).toBe(
      "Name needs a value.",
    );
    expect(await messageOf(fail(CustomErrorCode.recordImportTooLarge, [], { records: 100, links: 500 }))).toBe(
      "One import can hold at most 100 records and 500 links. Split the document into several imports.",
    );
  });
});
