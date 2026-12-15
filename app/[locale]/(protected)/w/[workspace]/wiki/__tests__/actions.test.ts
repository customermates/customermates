import { beforeEach, describe, expect, it, vi } from "vitest";

import { createZodError } from "@/core/validation/validation.utils";
import { CustomErrorCode } from "@/core/validation/validation.types";

const mocks = vi.hoisted(() => ({ update: vi.fn(), remove: vi.fn() }));

vi.mock("@/core/di", () => ({
  getUpdateWikiPageInteractor: () => ({ invoke: mocks.update }),
  getDeleteWikiPageInteractor: () => ({ invoke: mocks.remove }),
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
}));

import { deleteWikiPageAction, updateWikiPageAction } from "../actions";

beforeEach(() => vi.clearAllMocks());

describe("Wiki page concurrency conflicts", () => {
  const input = { id: "00000000-0000-4000-8000-000000000003", expectedUpdatedAt: new Date() };

  it.each([
    ["a stale-page conflict", { kind: "conflict", error: CustomErrorCode.wikiPageConflict }, "conflict"],
    ["a validation failure", { error: CustomErrorCode.invalidUrl }, "validation"],
  ])("serializes %s with the existing typed failure contract", async (_case, params, kind) => {
    const failure = { ok: false, error: createZodError("Failed", ["expectedUpdatedAt"], params) };
    mocks.update.mockResolvedValue(failure);
    mocks.remove.mockResolvedValue(failure);

    expect(await updateWikiPageAction({ ...input, title: "Title" })).toMatchObject({
      ok: false,
      failure: { kind, issues: [{ path: ["expectedUpdatedAt"], message: "Failed" }] },
    });
    expect(await deleteWikiPageAction(input)).toMatchObject({
      ok: false,
      failure: { kind, issues: [{ path: ["expectedUpdatedAt"], message: "Failed" }] },
    });
  });
});
