import type { StoredSetupInterview, WorkspaceSetupStatus } from "@/ee/workspace-setup/workspace-setup.schema";
import type { OnboardingWizardProgress } from "@/features/onboarding-wizard/onboarding-wizard-progress.schema";
import type { OperatorBillingUsageDto, WorkspaceActivationDto, WorkspaceBillingUsageDto } from "./billing-usage.schema";

import { WORKSPACE_SETUP_BUILD_STATUSES } from "@/ee/workspace-setup/workspace-setup.schema";
import { SETUP_QUESTION_IDS } from "@/features/workspace-setup/setup-interview";

export const ONBOARDING_STEPS = [
  "opened",
  ...SETUP_QUESTION_IDS,
  "followUps",
  "plan",
  "build",
  "invite",
  "channel",
  "finished",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export type OnboardingFacts = {
  wizardCompletedAt: Date | null;
  setupStepCompletedAt: Date | null;
  savedWizardStep: OnboardingWizardProgress["step"] | null;
  setup: {
    status: WorkspaceSetupStatus;
    interview: Pick<StoredSetupInterview, "reachedQuestion" | "followUps" | "plan">;
    finishedAt: Date | null;
  } | null;
  lastRecordCreatedAt: Date | null;
};

export function onboardingStep(facts: OnboardingFacts): OnboardingStep {
  const { wizardCompletedAt, setupStepCompletedAt, savedWizardStep, setup } = facts;
  if (wizardCompletedAt) return "finished";
  if (setupStepCompletedAt) return savedWizardStep ?? "invite";
  if (!setup) return savedWizardStep ?? "opened";
  if (WORKSPACE_SETUP_BUILD_STATUSES.has(setup.status)) return "build";
  if (setup.status !== "interview" || setup.interview.plan !== "idle") return "plan";
  if (setup.interview.followUps === "completed") return "followUps";
  return setup.interview.reachedQuestion ?? "opened";
}

export function ownRecordCreated({ setup, lastRecordCreatedAt }: OnboardingFacts): boolean {
  if (!lastRecordCreatedAt || setup?.status === "building") return false;
  return !setup?.finishedAt || lastRecordCreatedAt > setup.finishedAt;
}

export function firstStepsSummary(args: {
  workspaces: readonly WorkspaceBillingUsageDto[];
  window: { from: Date; to: Date };
  accountsWithoutWorkspace: OperatorBillingUsageDto["firstSteps"]["accountsWithoutWorkspace"];
}): OperatorBillingUsageDto["firstSteps"] {
  const { window, accountsWithoutWorkspace } = args;
  const opened = args.workspaces.filter(({ createdAt }) => createdAt >= window.from && createdAt < window.to);
  const live = opened.flatMap(({ activation }) => activation ?? []);
  const count = (reached: (workspace: WorkspaceActivationDto) => boolean) => live.filter(reached).length;

  return {
    accountsWithoutWorkspace,
    workspacesOpened: opened.length,
    deletedSince: opened.filter(({ deletedAt }) => deletedAt !== null).length,
    standing: ONBOARDING_STEPS.map((step) => ({
      step,
      workspaces: count((workspace) => workspace.onboardingStep === step),
    })),
    ownRecordCreated: count((workspace) => workspace.ownRecordCreated),
    channelConnected: count(({ firstValue }) => firstValue.firstChannelConnectedAt !== null),
    agentConnected: count(({ firstValue }) => firstValue.agentFirstCallAt !== null),
    paid: count(({ firstValue }) => firstValue.paidAt !== null),
  };
}
