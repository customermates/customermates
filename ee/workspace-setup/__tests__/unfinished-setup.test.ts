import type { StoredSetupPhase, WorkspaceSetupPhase, WorkspaceSetupRecord } from "../workspace-setup.schema";

import { beforeEach, describe, expect, it, vi } from "vitest";

const environment = vi.hoisted(() => ({ APP_MODE: "cloud" as string }));
vi.mock("@/env", () => ({ env: environment }));
vi.mock("@/core/decorators/tenant-interactor.decorator", () => ({
  TenantInteractor: () => (target: unknown) => target,
}));

import { GetUnfinishedSetupInteractor } from "../get-unfinished-setup.interactor";
import { SETUP_RETRY_OFFER_MS, unfinishedSetup } from "../unfinished-setup";
import { SETUP_PHASE_STALE_MS, emptySetupPhase } from "../workspace-setup-phases";

const SETUP_ID = "7d0f8a62-55c4-4d55-9a4c-0c2f1d1b9f10";
const NOW = new Date("2026-12-25T10:00:00.000Z");
const PHASES: WorkspaceSetupPhase[] = ["knowledgeBase", "dataModel", "views", "records", "dashboard"];

function phase(status: StoredSetupPhase["status"], error: StoredSetupPhase["error"] = null, at = NOW) {
  return { ...emptySetupPhase(), status, error, attempts: 1, claimedAt: at.toISOString(), startedAt: at.toISOString() };
}

function setup(
  status: WorkspaceSetupRecord["status"],
  phases: Partial<Record<WorkspaceSetupPhase, StoredSetupPhase>> = {},
  confirmedAt: Date | null = NOW,
) {
  return {
    id: SETUP_ID,
    status,
    confirmedAt,
    startedAt: NOW,
    phases: { ...Object.fromEntries(PHASES.map((key) => [key, phase("completed")])), ...phases },
  } as WorkspaceSetupRecord;
}

describe("unfinishedSetup", () => {
  it("offers a failed part again after the build is over", () => {
    expect(unfinishedSetup(setup("failed", { dashboard: phase("failed", "generation") }), NOW)).toEqual({
      setupId: SETUP_ID,
      building: false,
      failedPhases: [{ key: "dashboard", error: "generation" }],
    });
    expect(unfinishedSetup(setup("completed", { knowledgeBase: phase("stopped", "spendCap") }), NOW)).toEqual({
      setupId: SETUP_ID,
      building: false,
      failedPhases: [{ key: "knowledgeBase", error: "spendCap" }],
    });
  });

  it("offers only the part the others wait for", () => {
    const failed = setup("failed", {
      dataModel: phase("failed", "aiUnavailable"),
      views: phase("failed", "dependency"),
      records: phase("failed", "dependency"),
      dashboard: phase("failed", "dependency"),
    });

    expect(unfinishedSetup(failed, NOW)?.failedPhases).toEqual([{ key: "dataModel", error: "aiUnavailable" }]);
  });

  it("knows a build that still runs and one that got stuck", () => {
    expect(unfinishedSetup(setup("building", { records: phase("running") }), NOW)).toEqual({
      setupId: SETUP_ID,
      building: true,
      failedPhases: [],
    });
    const stuckAt = new Date(NOW.getTime() - SETUP_PHASE_STALE_MS - 1);
    expect(unfinishedSetup(setup("building", { records: phase("running", null, stuckAt) }), NOW)).toEqual({
      setupId: SETUP_ID,
      building: false,
      failedPhases: [{ key: "records", error: null }],
    });
  });

  it("is quiet for a finished, an unconfirmed and an old setup", () => {
    const failed = { dashboard: phase("failed", "generation") };
    const old = new Date(NOW.getTime() - SETUP_RETRY_OFFER_MS - 1);

    expect(unfinishedSetup(setup("completed"), NOW)).toBeNull();
    expect(unfinishedSetup(setup("interview", {}, null), NOW)).toBeNull();
    expect(unfinishedSetup(setup("failed", failed, old), NOW)).toBeNull();
  });
});

describe("GetUnfinishedSetupInteractor", () => {
  const findCurrent = vi.fn();
  const has = vi.fn();
  const interactor = () => new GetUnfinishedSetupInteractor({ findCurrent }, { has });

  beforeEach(() => {
    vi.clearAllMocks();
    environment.APP_MODE = "cloud";
    has.mockReturnValue(true);
    findCurrent.mockResolvedValue(
      setup("failed", { dashboard: phase("failed", "generation", new Date()) }, new Date()),
    );
  });

  it("answers with the failed parts for somebody who may change the lists", async () => {
    await expect(interactor().invoke()).resolves.toEqual({
      ok: true,
      data: { setupId: SETUP_ID, building: false, failedPhases: [{ key: "dashboard", error: "generation" }] },
    });
  });

  it("reads nothing for a member without that right, on a self-hosted instance and in the demo", async () => {
    has.mockReturnValue(false);
    await expect(interactor().invoke()).resolves.toEqual({ ok: true, data: null });
    has.mockReturnValue(true);
    for (const mode of ["self-hosted", "demo"]) {
      environment.APP_MODE = mode;
      await expect(interactor().invoke()).resolves.toEqual({ ok: true, data: null });
    }
    expect(findCurrent).not.toHaveBeenCalled();
  });

  it("has nothing to offer without a setup", async () => {
    findCurrent.mockResolvedValue(null);
    await expect(interactor().invoke()).resolves.toEqual({ ok: true, data: null });
  });
});
