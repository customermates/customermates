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
import { GetIncomingWebhookFieldsInteractor } from "../get-incoming-webhook-fields.interactor";
import { ManageIncomingWebhookInteractor } from "../manage-incoming-webhook.interactor";
import { NAME_FIELD, TYPE_ID, USER_ID, createModel } from "./incoming-webhook-fixtures";

function interactor({ readable = true, model = createModel() } = {}) {
  const access = { actor: { id: USER_ID }, canReadType: () => readable };
  return new GetIncomingWebhookFieldsInteractor(
    { getModel: () => Promise.resolve(model) },
    { load: () => Promise.resolve(access as never) },
  );
}

const errorCode = (result: { ok: boolean; error?: { issues: ReadonlyArray<unknown> } }) =>
  (result.error?.issues[0] as { params?: { error?: string } } | undefined)?.params?.error;

beforeEach(() => {
  mockUser = createMockUserWithPermissions([{ resource: Resource.api, action: Action.readAll }]);
});

describe("GetIncomingWebhookFieldsInteractor", () => {
  it("lists the fields a mapping may fill, also in the demo, where nothing can be changed", async () => {
    const result = await interactor().invoke({ typeId: TYPE_ID });

    expect(result.ok && result.data.fields.map((field) => field.fieldId)).toContain(NAME_FIELD);
    expect(isAllowedInDemoMode(GetIncomingWebhookFieldsInteractor)).toBe(true);
    expect(isAllowedInDemoMode(ManageIncomingWebhookInteractor)).toBe(false);
  });

  it("answers not found for a list that is unknown or unreadable", async () => {
    const unknown = await interactor({ model: createModel({ types: [] }) }).invoke({ typeId: TYPE_ID });
    const hidden = await interactor({ readable: false }).invoke({ typeId: TYPE_ID });

    expect(errorCode(unknown)).toBe(CustomErrorCode.recordTypeNotFound);
    expect(errorCode(hidden)).toBe(CustomErrorCode.recordTypeNotFound);
  });

  it("refuses a member who may not read webhooks", async () => {
    mockUser = createMockUserWithPermissions([]);

    await expect(interactor().invoke({ typeId: TYPE_ID })).rejects.toThrow();
  });
});
