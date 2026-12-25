import { describe, expect, it, vi } from "vitest";

const getP13n = vi.hoisted(() => vi.fn());

vi.mock("@/core/di", async () => {
  const { GetP13nInteractor } = await import("@/features/p13n/get-p13n.interactor");
  const { createMockUser } = await import("@/tests/helpers/mock-user");

  return {
    getUserService: () => ({ getActiveUserOrThrow: () => Promise.resolve(createMockUser()) }),
    getGetP13nInteractor: () => new GetP13nInteractor({ getP13n }),
  };
});

import { getP13nAction } from "../actions";

describe("reading a saved personalization", () => {
  it("hands out what is stored under the key", async () => {
    getP13n.mockResolvedValueOnce({ p13nId: "sidebar" });

    await expect(getP13nAction({ p13nId: "sidebar" })).resolves.toEqual({ ok: true, data: { p13nId: "sidebar" } });
  });

  it("answers an empty key with words at the key and asks nobody", async () => {
    getP13n.mockClear();

    await expect(getP13nAction({ p13nId: "" })).resolves.toMatchObject({
      ok: false,
      error: { properties: { p13nId: { errors: [expect.stringMatching(/\w/)] } } },
    });
    expect(getP13n).not.toHaveBeenCalled();
  });
});
