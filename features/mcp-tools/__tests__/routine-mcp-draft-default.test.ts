import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

const mocks = vi.hoisted(() => ({ upsert: vi.fn() }));
vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
  getLocale: () => Promise.resolve("en"),
}));
vi.mock("@/core/di", () => ({ getUpsertRoutineInteractor: () => ({ invoke: mocks.upsert }) }));

const { manageRoutinesTool } = await import("../routine.mcp-tools");

const schedule = {
  name: "Weekly pipeline summary",
  prompt: "Summarise the open pipeline. Change nothing.",
  triggerKind: "schedule",
  cronExpression: "0 10 * * 1",
  timezone: "Europe/Berlin",
} as const;

async function run(args: Record<string, unknown>) {
  return manageRoutinesTool.execute(manageRoutinesTool.inputSchema.parse(args));
}

beforeEach(() => {
  mocks.upsert.mockReset();
  mocks.upsert.mockImplementation((input: { enabled?: boolean; name?: string }) =>
    Promise.resolve({ ok: true, data: { id: randomUUID(), name: input.name, enabled: input.enabled } }),
  );
});

describe("manage_routines create default", () => {
  it("creates a draft when enabled is omitted", async () => {
    await run({ action: "create", ...schedule });
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ id: undefined, enabled: false }));
  });

  it("creates a running routine only when enabled true is passed", async () => {
    await run({ action: "create", ...schedule, enabled: true });
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
  });

  it("leaves enabled unchanged on an update that omits it", async () => {
    const id = randomUUID();
    await run({ action: "update", id, name: "Renamed" });
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ id, enabled: undefined }));
  });

  it("says in the description and the field that an omitted flag saves a draft", () => {
    expect(manageRoutinesTool.description).toContain("Omitting enabled on create saves a draft");
    expect(manageRoutinesTool.description).not.toContain("LIVE");
    expect(manageRoutinesTool.inputSchema.shape.enabled.description).toContain("pass enabled true to switch it on");
  });
});
