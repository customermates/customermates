import { describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import {
  MOCK_ENV_MODULE,
  MOCK_PRISMA_DB_MODULE,
  MOCK_ZOD_MODULE,
  createMockDiModule,
} from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);

import { isAllowedInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { GetCalendarSubscriptionsInteractor } from "../get-calendar-subscriptions.interactor";
import { ManageCalendarSubscriptionsInteractor } from "../manage-calendar-subscriptions.interactor";

describe("GetCalendarSubscriptionsInteractor", () => {
  it("lists the private addresses by their day and never the address itself", async () => {
    const list = vi.fn().mockResolvedValue([{ id: "first", createdAt: new Date("2026-11-02T09:00:00.000Z") }]);

    const result = await new GetCalendarSubscriptionsInteractor({ list }).invoke();

    expect(result).toEqual({
      ok: true,
      data: { subscriptions: [{ id: "first", createdAt: "2026-11-02T09:00:00.000Z" }] },
    });
  });

  it("answers in the demo, where creating and revoking stay closed", () => {
    expect(isAllowedInDemoMode(GetCalendarSubscriptionsInteractor)).toBe(true);
    expect(isAllowedInDemoMode(ManageCalendarSubscriptionsInteractor)).toBe(false);
  });
});
