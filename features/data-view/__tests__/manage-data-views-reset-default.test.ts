import { describe, expect, it, vi } from "vitest";

import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);

import { ManageDataViewsSchema } from "../manage-data-views.schema";

const SURFACE = "records:10000000-0000-4000-8000-000000000001";

describe("manage_data_views reset", () => {
  it("resets the All view when no viewKey is given", () => {
    const parsed = ManageDataViewsSchema.safeParse({ action: "reset", surfaceKey: SURFACE, fields: ["filters"] });

    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({ action: "reset", viewKey: "__all__", fields: ["filters"] });
  });

  it("keeps an explicit viewKey", () => {
    const parsed = ManageDataViewsSchema.safeParse({
      action: "reset",
      surfaceKey: SURFACE,
      viewKey: "__all__",
      fields: ["sortDescriptor"],
    });

    expect(parsed.data).toMatchObject({ viewKey: "__all__" });
  });
});
