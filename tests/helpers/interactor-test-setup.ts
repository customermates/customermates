/**
 * Shared mock module factories for interactor tests.
 *
 * vi.mock() calls must stay at the top level of each test file (Vitest hoists them),
 * but the RETURN VALUES can come from a shared helper.
 *
 * The DI mock needs a reference to the mock user. Because vi.mock factories are
 * hoisted above variable declarations, DI getter functions capture `mockUser` lazily
 * (they only read it when called, not when the factory object is constructed).
 * Each test file must therefore declare mockUser before the vi.mock call:
 *
 *   import { createMockUser } from "@/tests/helpers/mock-user";
 *   import {
 *     MOCK_ENV_MODULE, createMockDiModule, MOCK_ZOD_MODULE, MOCK_PRISMA_DB_MODULE,
 *   } from "@/tests/helpers/interactor-test-setup";
 *
 *   const mockUser = createMockUser();
 *
 *   vi.mock("@/env", () => MOCK_ENV_MODULE);
 *   vi.mock("@/core/di", () => createMockDiModule(mockUser));
 *   vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
 *   vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);
 */
import { vi } from "vitest";

import type * as container from "@/core/di";
import type { Action, Resource } from "@/generated/prisma";
import type { TenantUser } from "@/features/user/user.schema";

// ---------------------------------------------------------------------------
// @/env
// ---------------------------------------------------------------------------
export const MOCK_ENV_MODULE = {
  env: {
    NODE_ENV: "test" as const,
    APP_MODE: "self-hosted" as const,
    BASE_URL: "http://localhost:4000",
    RESEND_OPERATOR_EMAIL: "test@test.com",
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "0".repeat(32),
  },
};

// ---------------------------------------------------------------------------
// @/core/di -- accepts a mock user reference, read lazily inside getters
// ---------------------------------------------------------------------------
const makeFindIds = () => vi.fn().mockImplementation((ids: Set<string>) => Promise.resolve(new Set(ids)));

// Only what the container really has can be replaced, so a removed getter also has to leave the mock.
type Container = typeof container;
type ContainerStandIns = {
  [Name in keyof Container]?: Container[Name] extends (...args: never[]) => infer Service
    ? () => Partial<Service>
    : never;
};

/**
 * Returns the mock DI module. Accepts a getter function `() => mockUser`
 * instead of the user directly, because vi.mock factories are hoisted above
 * variable declarations -- the user won't be initialized when the factory runs.
 * The getter is only called inside lazy repo/service functions at test runtime.
 */
export function createMockDiModule(getMockUser: () => TenantUser) {
  return {
    getGetRecordNavigationInteractor: () => ({
      invoke: vi
        .fn()
        .mockResolvedValue({
          ok: true,
          data: { companyId: getMockUser().companyId, schemaRevision: 1, canManageSchema: false, types: [] },
        }),
    }),
    getUserService: () => ({
      getActiveUserOrThrow: vi.fn().mockResolvedValue(getMockUser()),
      getActiveTenantUserOrThrow: vi.fn().mockResolvedValue(getMockUser()),
      hasPermission: vi.fn().mockImplementation((resource: Resource, action: Action) => {
        const user = getMockUser();
        if (!user.role) return false;
        if (user.role.isSystemRole) return true;
        return user.role.permissions.some((p) => p.resource === resource && p.action === action);
      }),
    }),
    getWebhookRepo: () => ({ findIds: makeFindIds() }),
    getMessagingRepo: () => ({ findThreadIds: makeFindIds() }),
  } satisfies ContainerStandIns;
}

// ---------------------------------------------------------------------------
// @/core/validation/zod-error-map-server
// ---------------------------------------------------------------------------
export const MOCK_ZOD_MODULE = {
  getZodParseContext: vi.fn().mockResolvedValue(undefined),
};

// ---------------------------------------------------------------------------
// @/prisma/db
// ---------------------------------------------------------------------------
export const MOCK_PRISMA_DB_MODULE = {
  prisma: {
    $transaction: vi.fn().mockImplementation((fn: any) =>
      fn({
        $executeRaw: vi.fn().mockResolvedValue(undefined),
        webhookDelivery: { createMany: vi.fn() },
      }),
    ),
    $extends: vi.fn().mockReturnThis(),
  },
};
