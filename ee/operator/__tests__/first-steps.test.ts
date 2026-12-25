import { describe, expect, it } from "vitest";

import type { WorkspaceActivationDto, WorkspaceBillingUsageDto } from "../billing-usage.schema";
import type { OnboardingFacts } from "../first-steps";

import { firstStepsSummary, onboardingStep, ownRecordCreated } from "../first-steps";

type Setup = NonNullable<OnboardingFacts["setup"]>;

const BUILT = new Date("2026-12-10T10:00:00.000Z");
const LATER = new Date("2026-12-10T10:20:00.000Z");

function facts(overrides: Partial<OnboardingFacts> = {}): OnboardingFacts {
  return {
    wizardCompletedAt: null,
    setupStepCompletedAt: null,
    savedWizardStep: null,
    setup: null,
    lastRecordCreatedAt: null,
    ...overrides,
  };
}

function setup(status: Setup["status"], interview: Partial<Setup["interview"]> = {}): Setup {
  return {
    status,
    interview: { reachedQuestion: null, followUps: "idle", plan: "idle", ...interview },
    finishedAt: null,
  };
}

describe("onboardingStep", () => {
  it.each([
    ["a workspace without a setup", facts(), "opened"],
    ["a setup from before the question pages were recorded", facts({ setup: setup("interview") }), "opened"],
    ["the furthest question page", facts({ setup: setup("interview", { reachedQuestion: "mainSteps" }) }), "mainSteps"],
    [
      "the page with a few more details",
      facts({ setup: setup("interview", { reachedQuestion: "charge", followUps: "completed" }) }),
      "followUps",
    ],
    ["a plan that is being drafted", facts({ setup: setup("planning", { plan: "running" }) }), "plan"],
    ["a plan that failed", facts({ setup: setup("interview", { reachedQuestion: "charge", plan: "failed" }) }), "plan"],
    ["a plan nobody confirmed", facts({ setup: setup("planned", { plan: "completed" }) }), "plan"],
    ["a build that failed", facts({ setup: setup("failed") }), "build"],
    ["a finished build nobody went on from", facts({ setup: setup("completed") }), "build"],
    ["the invitations after the setup", facts({ setupStepCompletedAt: BUILT, setup: setup("completed") }), "invite"],
    [
      "an empty start in the middle of the questions",
      facts({
        setupStepCompletedAt: BUILT,
        savedWizardStep: "channel",
        setup: setup("interview", { reachedQuestion: "purpose" }),
      }),
      "channel",
    ],
    [
      "a finished onboarding",
      facts({ wizardCompletedAt: LATER, setupStepCompletedAt: BUILT, savedWizardStep: "channel" }),
      "finished",
    ],
  ])("places %s", (_situation, given, step) => {
    expect(onboardingStep(given)).toBe(step);
  });
});

describe("ownRecordCreated", () => {
  const built = { ...setup("completed"), finishedAt: BUILT };

  it("leaves out the example records of the setup", () => {
    expect(ownRecordCreated(facts({ setup: setup("building"), lastRecordCreatedAt: BUILT }))).toBe(false);
    expect(ownRecordCreated(facts({ setup: built, lastRecordCreatedAt: BUILT }))).toBe(false);
  });

  it("counts a record created after the setup or without one", () => {
    expect(ownRecordCreated(facts({ setup: built, lastRecordCreatedAt: LATER }))).toBe(true);
    expect(ownRecordCreated(facts({ setup: setup("interview"), lastRecordCreatedAt: LATER }))).toBe(true);
    expect(ownRecordCreated(facts({ lastRecordCreatedAt: LATER }))).toBe(true);
    expect(ownRecordCreated(facts())).toBe(false);
  });
});

describe("firstStepsSummary", () => {
  const window = { from: new Date("2026-12-01T00:00:00.000Z"), to: new Date("2027-01-01T00:00:00.000Z") };

  function opened(
    reached: { ownRecord?: boolean; channel?: boolean; agent?: boolean; paid?: boolean } | null,
    createdAt = BUILT,
  ) {
    const at = (done?: boolean) => (done ? LATER : null);
    const activation = reached && {
      onboardingStep: "finished",
      ownRecordCreated: reached.ownRecord ?? false,
      firstValue: {
        firstChannelConnectedAt: at(reached.channel),
        agentFirstCallAt: at(reached.agent),
        paidAt: at(reached.paid),
      },
    };
    return {
      createdAt,
      deletedAt: reached ? null : LATER,
      activation: activation as WorkspaceActivationDto | null,
    } as WorkspaceBillingUsageDto;
  }

  it("counts how many of the workspaces that still exist ever reached each step", () => {
    const everything = { ownRecord: true, channel: true, agent: true, paid: true };
    const workspaces = [
      opened(everything),
      opened({ ownRecord: true, channel: true, agent: true }),
      opened({ ownRecord: true, channel: true }),
      opened({ ownRecord: true }),
      opened({}),
      opened(null),
      opened(everything, new Date("2026-11-30T23:59:59.000Z")),
    ];

    const summary = firstStepsSummary({ workspaces, window, accountsWithoutWorkspace: null });

    expect(summary).toMatchObject({
      workspacesOpened: 6,
      deletedSince: 1,
      ownRecordCreated: 4,
      channelConnected: 3,
      agentConnected: 2,
      paid: 1,
    });
    expect(summary.standing.filter(({ workspaces }) => workspaces > 0)).toEqual([{ step: "finished", workspaces: 5 }]);
  });
});
