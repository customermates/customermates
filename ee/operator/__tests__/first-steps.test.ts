import { describe, expect, it } from "vitest";

import type { OnboardingFacts } from "../first-steps";

import { onboardingStep, ownRecordCreated } from "../first-steps";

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
