import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { CustomErrorCode } from "@/core/validation/validation.types";

import { Validate } from "../validate.decorator";

vi.mock("@/core/validation/zod-error-map-server", () => ({
  getZodParseContext: vi.fn().mockResolvedValue(undefined),
}));

type Result = { ok: true; data: unknown } | { ok: false; error: z.ZodError };

function buildInteractor(schema: z.ZodType) {
  const body = vi.fn((data: unknown) => Promise.resolve({ ok: true as const, data }));
  const refinement = vi.fn();

  class TestInteractor {
    invoke(data: unknown): Promise<Result> {
      return body(data);
    }
  }

  const descriptor = Object.getOwnPropertyDescriptor(TestInteractor.prototype, "invoke") as PropertyDescriptor;
  Validate(schema.superRefine(refinement))(TestInteractor.prototype, "invoke", descriptor);
  Object.defineProperty(TestInteractor.prototype, "invoke", descriptor);

  return { interactor: new TestInteractor(), body, refinement };
}

const SearchSchema = z.object({
  search: z.string().trim().max(500),
  groupPage: z.object({ overrides: z.record(z.string(), z.number()) }).optional(),
});

describe("Validate refuses text no field can store", () => {
  it("refuses a null character in a plain string field with a validation issue at its path", async () => {
    const { interactor, body, refinement } = buildInteractor(SearchSchema);

    const result = await interactor.invoke({ search: "a\u0000b" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.issues).toEqual([
      expect.objectContaining({
        code: "custom",
        path: ["search"],
        params: { error: CustomErrorCode.mustNotContainNullChars },
      }),
    ]);
    expect(refinement).not.toHaveBeenCalled();
    expect(body).not.toHaveBeenCalled();
  });

  it("refuses a lone surrogate and a null character in an object key", async () => {
    const { interactor, body } = buildInteractor(SearchSchema);

    const result = await interactor.invoke({ search: "a\udc00", groupPage: { overrides: { "k\u0000": 1 } } });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.issues.map((issue) => [issue.path, (issue as { params?: unknown }).params])).toEqual([
      [["search"], { error: CustomErrorCode.mustNotContainInvalidChars }],
      [["groupPage", "overrides", "k\u0000"], { error: CustomErrorCode.mustNotContainNullChars }],
    ]);
    expect(body).not.toHaveBeenCalled();
  });

  it("passes ordinary text through to the schema and the interactor", async () => {
    const { interactor, body } = buildInteractor(SearchSchema);

    await expect(interactor.invoke({ search: "  Grüße 👋 " })).resolves.toEqual({
      ok: true,
      data: { search: "Grüße 👋" },
    });
    expect(body).toHaveBeenCalledWith({ search: "Grüße 👋" });
  });
});
