import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE, createMockDiModule } from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();
const mode = vi.hoisted(() => ({ value: "cloud" }));

vi.mock("@/env", () => ({
  env: {
    ...MOCK_ENV_MODULE.env,
    get APP_MODE() {
      return mode.value;
    },
  },
}));
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/core/decorators/transaction-runner", () => ({
  runInTransaction: (work: () => Promise<unknown>) => work(),
}));
vi.mock("next-intl/server", () => ({ getTranslations: () => Promise.resolve((key: string) => key) }));

import { GetRecordActivityPresentationInteractor } from "@/features/activities/get-record-activity-presentation.interactor";
import { createCrmPreset, presetId } from "@/features/records/crm-preset";
import { GetRecordPresentationInteractor } from "@/features/records/get-record-presentation.interactor";

const workspace = randomUUID();
const views = { loadSurfaceState: () => Promise.resolve({ views: [], allState: {}, activeViewKey: null }) };

async function recordList() {
  const result = await new GetRecordPresentationInteractor(
    { getModel: () => Promise.resolve(createCrmPreset(workspace)) } as never,
    { load: () => Promise.resolve({ allowed: () => true, canManageSchema: true, canReadType: () => true }) } as never,
    views as never,
    { invoke: () => Promise.resolve({ ok: true, data: { records: [], total: 0 } }) } as never,
  ).invoke({ typeId: presetId(workspace, "deal"), params: {} });
  if (!result.ok) throw new Error("the list was refused");
  return result.data.result;
}

async function activityList() {
  const result = await new GetRecordActivityPresentationInteractor(
    views as never,
    { list: () => Promise.resolve([]), validate: () => Promise.resolve(null) } as never,
    { read: () => Promise.resolve({ ok: true, data: { items: [], nextCursor: null } }) } as never,
  ).invoke({ record: null, params: {} });
  if (!result.ok) throw new Error("the activities were refused");
  return result.data;
}

beforeEach(() => {
  mode.value = "cloud";
});

describe("changed views of records and activities", () => {
  it.each([
    ["cloud", true],
    ["self-hosted", true],
    ["demo", false],
  ])("in %s the browser may save them: %s", async (appMode, persistable) => {
    mode.value = appMode;

    expect((await recordList()).viewPersistable).toBe(persistable);
    expect((await activityList()).viewPersistable).toBe(persistable);
  });
});
