import { describe, expect, it, vi } from "vitest";

import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";
import { createMockUser } from "@/tests/helpers/mock-user";

vi.mock("@/env", () => ({ env: { ...MOCK_ENV_MODULE.env, APP_MODE: "cloud" } }));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

import type { SetupQuestionId } from "@/features/workspace-setup/setup-interview";
import type { WorkspaceSetupPatch, WorkspaceSetupRecord } from "../workspace-setup.schema";

import { runWithTenant } from "@/core/decorators/tenant-context";

import { RecordWorkspaceSetupQuestionInteractor } from "../record-workspace-setup-question.interactor";
import { StoredSetupInterviewSchema } from "../workspace-setup.schema";

const SETUP_ID = "5d0b1f9e-2c6a-4f43-9a1e-7b3c2d4e5f60";

function setupIn(status: WorkspaceSetupRecord["status"], stored: Record<string, unknown> = {}) {
  let setup = {
    id: SETUP_ID,
    status,
    answers: {},
    interview: StoredSetupInterviewSchema.parse(stored),
  } as unknown as WorkspaceSetupRecord;
  const patches: WorkspaceSetupPatch[] = [];
  const interactor = new RecordWorkspaceSetupQuestionInteractor({
    mutate: (id, change) => {
      if (id !== SETUP_ID) return Promise.resolve(null);
      const patch = change(setup);
      if (patch) {
        patches.push(patch);
        setup = { ...setup, ...patch };
      }
      return Promise.resolve({ setup, changed: Boolean(patch) });
    },
  });
  const reach = (question: SetupQuestionId, setupId = SETUP_ID) =>
    runWithTenant(createMockUser(), () => interactor.invoke({ setupId, question }));
  return { reach, patches, reached: () => setup.interview.reachedQuestion };
}

describe("recording the question page the owner reached", () => {
  it("keeps the furthest page when the owner goes back", async () => {
    const { reach, reached } = setupIn("interview");
    expect(reached()).toBeNull();

    await reach("workWith");
    await reach("purpose");
    expect(await reach("workWith")).toEqual({ ok: true, data: { recorded: false } });
    expect(reached()).toBe("purpose");

    expect(await reach("charge")).toEqual({ ok: true, data: { recorded: true } });
    expect(reached()).toBe("charge");
  });

  it("stores the name of the page and leaves the rest of the setup as it is", async () => {
    const stored = { templateSlug: "client-tracker" };
    const { reach, patches } = setupIn("interview", stored);

    await reach("purpose");

    expect(patches).toEqual([
      { interview: { ...StoredSetupInterviewSchema.parse(stored), reachedQuestion: "purpose" } },
    ]);
  });

  it("changes nothing once the plan is being drafted", async () => {
    const { reach, patches } = setupIn("planned", { reachedQuestion: "purpose" });

    expect(await reach("charge")).toEqual({ ok: true, data: { recorded: false } });
    expect(patches).toEqual([]);
  });

  it("refuses a setup of another workspace", async () => {
    const { reach } = setupIn("interview");

    expect((await reach("purpose", "6d0b1f9e-2c6a-4f43-9a1e-7b3c2d4e5f61")).ok).toBe(false);
  });

  it("reads a setup whose stored page no longer exists as not recorded", () => {
    expect(StoredSetupInterviewSchema.parse({ reachedQuestion: "budget" }).reachedQuestion).toBeNull();
  });
});
