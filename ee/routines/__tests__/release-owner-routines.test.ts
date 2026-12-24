import { describe, expect, it, vi } from "vitest";

import { isTenantGuardBypassed } from "@/core/decorators/tenant-context";

import { ReleaseOwnerRoutinesInteractor } from "../release-owner-routines.interactor";

const COMPANY = "00000000-0000-4000-8000-000000000011";
const OWNER = "00000000-0000-4000-8000-000000000010";
const NOW = new Date("2026-11-16T08:00:00.000Z");

function setup() {
  const calls: string[] = [];
  const reconcile = {
    invoke: vi.fn(() => {
      calls.push("reconcile");
      return Promise.resolve(undefined);
    }),
  };
  const repo = {
    blockPendingRoutineRunsForOwnerUnscoped: vi.fn(() => {
      calls.push("block");
      return Promise.resolve(2);
    }),
    disableRoutinesForOwnerUnscoped: vi.fn(() => {
      calls.push("routines");
      return Promise.resolve(3);
    }),
  };
  const rules = {
    disableOwnerRulesUnscoped: vi.fn(() => {
      calls.push("rules");
      return Promise.resolve(4);
    }),
  };
  const runners = {
    revokeOfMember: vi.fn(() => {
      calls.push("runners");
      return Promise.resolve(1);
    }),
  };
  const webhooks = {
    pauseOwnedBy: vi.fn(() => {
      calls.push("webhooks");
      return Promise.resolve(["webhook-1", "webhook-2"]);
    }),
  };
  const interactor = new ReleaseOwnerRoutinesInteractor(repo, reconcile as never, rules, runners, webhooks);
  return { calls, repo, rules, runners, webhooks, interactor };
}

describe("releasing everything an unavailable owner runs", () => {
  it("blocks the owner's runs and switches off their routines, automation rules and webhooks", async () => {
    const { calls, repo, rules, runners, webhooks, interactor } = setup();

    expect(await interactor.invoke({ companyId: COMPANY, ownerUserId: OWNER, now: NOW })).toEqual({
      blocked: 2,
      disabled: 3,
      rulesDisabled: 4,
      webhooksPaused: 2,
      runnersRevoked: 1,
    });
    expect(calls).toEqual(["reconcile", "block", "routines", "rules", "webhooks", "runners"]);
    expect(webhooks.pauseOwnedBy).toHaveBeenCalledExactlyOnceWith(COMPANY, OWNER);
    expect(runners.revokeOfMember).toHaveBeenCalledExactlyOnceWith({ companyId: COMPANY, userId: OWNER, at: NOW });
    expect(repo.disableRoutinesForOwnerUnscoped).toHaveBeenCalledWith({
      companyId: COMPANY,
      ownerUserId: OWNER,
      now: NOW,
    });
    expect(rules.disableOwnerRulesUnscoped).toHaveBeenCalledExactlyOnceWith(COMPANY, OWNER, "ownerInactive");
  });

  it("runs every step for a caller that stands in no workspace, like the operator console", async () => {
    const { calls, webhooks, interactor } = setup();
    webhooks.pauseOwnedBy.mockImplementation(() => {
      calls.push(isTenantGuardBypassed() ? "webhooks" : "webhooks of the caller");
      return Promise.resolve(["webhook-1"]);
    });

    expect(await interactor.invoke({ companyId: COMPANY, ownerUserId: OWNER })).toMatchObject({ webhooksPaused: 1 });
    expect(calls).toEqual(["reconcile", "block", "routines", "rules", "webhooks", "runners"]);
  });
});
