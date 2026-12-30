import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser, createMockUserWithPermissions } from "@/tests/helpers/mock-user";
import {
  MOCK_ENV_MODULE,
  MOCK_PRISMA_DB_MODULE,
  MOCK_ZOD_MODULE,
  createMockDiModule,
} from "@/tests/helpers/interactor-test-setup";

let mockUser = createMockUser();

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

import { isAllowedInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { Action, Resource } from "@/generated/prisma";
import { GetIncomingWebhookDeliveriesInteractor } from "../get-incoming-webhook-deliveries.interactor";
import { ManageIncomingWebhookInteractor } from "../manage-incoming-webhook.interactor";
import { ReceiveIncomingWebhookInteractor } from "../receive-incoming-webhook.interactor";
import { HOOK_ID, PAYLOAD, TYPE_ID, USER_ID } from "./incoming-webhook-fixtures";

const now = new Date("2026-11-13T10:00:00.000Z");

function interactor({ found = true, creatable = true, readable = true } = {}) {
  const listDeliveries = vi.fn(() =>
    Promise.resolve([
      {
        id: "00000000-0000-4000-8000-0000000000d1",
        outcome: "created",
        statusCode: 201,
        message: null,
        recordId: null,
        payloadBytes: 42,
        payload: PAYLOAD,
        createdAt: now,
      },
    ]),
  );
  const access = { actor: { id: USER_ID }, allowed: () => creatable, canReadType: () => readable };
  const read = new GetIncomingWebhookDeliveriesInteractor(
    { findWebhook: () => Promise.resolve(found ? ({ id: HOOK_ID, typeId: TYPE_ID } as never) : null), listDeliveries },
    { load: () => Promise.resolve(access as never) },
  );
  return { listDeliveries, read };
}

const errorCode = (result: { ok: boolean; error?: { issues: ReadonlyArray<unknown> } }) =>
  (result.error?.issues[0] as { params?: { error?: string } } | undefined)?.params?.error;

beforeEach(() => {
  mockUser = createMockUserWithPermissions([{ resource: Resource.api, action: Action.readAll }]);
});

describe("GetIncomingWebhookDeliveriesInteractor", () => {
  it("lists what arrived at the address", async () => {
    const { listDeliveries, read } = interactor();

    const result = await read.invoke({ id: HOOK_ID, limit: 50 });

    expect(listDeliveries).toHaveBeenCalledExactlyOnceWith(HOOK_ID, 50);
    expect(result.ok && result.data.deliveries).toEqual([
      expect.objectContaining({ outcome: "created", statusCode: 201, createdAt: now.toISOString() }),
    ]);
  });

  it("answers in the demo, where nobody can change a webhook or send anything to its address", () => {
    expect(isAllowedInDemoMode(GetIncomingWebhookDeliveriesInteractor)).toBe(true);
    expect(isAllowedInDemoMode(ManageIncomingWebhookInteractor)).toBe(false);
    expect(isAllowedInDemoMode(ReceiveIncomingWebhookInteractor)).toBe(false);
  });

  it.each([
    ["an unknown webhook", { found: false }],
    ["a webhook of a list the member may not create records in", { creatable: false }],
    ["a webhook of a list the member may not read", { readable: false }],
  ])("answers not found for %s", async (_case, options) => {
    const { listDeliveries, read } = interactor(options);

    expect(errorCode(await read.invoke({ id: HOOK_ID, limit: 50 }))).toBe(CustomErrorCode.incomingWebhookNotFound);
    expect(listDeliveries).not.toHaveBeenCalled();
  });

  it("refuses a member who may not read webhooks", async () => {
    mockUser = createMockUserWithPermissions([]);
    const { listDeliveries, read } = interactor();

    await expect(read.invoke({ id: HOOK_ID, limit: 50 })).rejects.toThrow();
    expect(listDeliveries).not.toHaveBeenCalled();
  });
});
