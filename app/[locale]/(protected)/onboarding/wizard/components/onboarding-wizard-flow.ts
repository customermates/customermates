import type { OnboardingJob } from "@/features/onboarding-funnel/onboarding-job";
import type { TeamSize } from "@/features/onboarding-funnel/team-size";
import type { OnboardingWizardProgress } from "@/features/onboarding-wizard/onboarding-wizard-progress.schema";

import { isTeam } from "@/features/onboarding-funnel/team-size";

export const WIZARD_STEPS = ["profile", "setup", "invite", "channel", "finish"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

export type WizardJob = "workspace" | "followup";

export type WizardFlowContext = {
  setupAvailable: boolean;
  ownerFlow?: boolean;
  channelAvailable?: boolean;
  teamInvite?: boolean;
};

type WizardAppMode = "cloud" | "self-hosted" | "demo";

export function wizardOwnerFlow(appMode: WizardAppMode, isInvited: boolean): boolean {
  return !isInvited && appMode !== "demo";
}

export function wizardJob(choice: { selectedJob: OnboardingJob | null; signupJob: OnboardingJob | null }): WizardJob {
  return (choice.selectedJob ?? choice.signupJob) === "followup" ? "followup" : "workspace";
}

export function buildWizardFlowContext(input: {
  appMode: WizardAppMode;
  isInvited: boolean;
  profileCompleted: boolean;
  setupOffered: boolean;
  teamSize: TeamSize | null | undefined;
}): WizardFlowContext {
  const ownerFlow = wizardOwnerFlow(input.appMode, input.isInvited);
  return {
    setupAvailable: !input.isInvited && (input.profileCompleted ? input.setupOffered : input.appMode === "cloud"),
    ownerFlow,
    channelAvailable: ownerFlow && input.appMode === "cloud",
    teamInvite: ownerFlow && isTeam(input.teamSize),
  };
}

export function wizardSteps(context: WizardFlowContext, emptyChosen = false): WizardStep[] {
  if (!(context.ownerFlow ?? false)) return ["profile", "finish"];
  return [
    "profile",
    ...(context.setupAvailable && !emptyChosen ? (["setup"] as const) : []),
    ...(context.teamInvite ? (["invite"] as const) : []),
    ...(context.channelAvailable ? (["channel"] as const) : []),
    "finish",
  ];
}

type PersistedStep = OnboardingWizardProgress["step"];

export function persistedWizardStep(step: WizardStep): PersistedStep {
  return step === "channel" ? "channel" : "invite";
}

export function wizardBackFloor(steps: readonly WizardStep[], step: WizardStep): number {
  const index = steps.indexOf(step);
  if (index <= 0 || step === "finish") return Math.max(index, 0);
  const setup = steps.indexOf("setup");
  return setup !== -1 && index > setup ? setup + 1 : 1;
}

export type WizardResumeInput = WizardFlowContext & {
  profileCompleted: boolean;
  isInvited: boolean;
  setupStepCompleted: boolean;
  savedStep?: PersistedStep;
};

export type WizardResume = { steps: WizardStep[]; resumeStepIndex: number };

function firstAfterSetup(steps: readonly WizardStep[], savedStep?: PersistedStep): WizardStep {
  if (savedStep !== undefined && steps.includes(savedStep)) return savedStep;
  return steps.find((step) => step === "invite" || step === "channel") ?? "finish";
}

export function resolveWizardResume(input: WizardResumeInput): WizardResume {
  const owner = !input.isInvited && (input.ownerFlow ?? false);
  const context: WizardFlowContext = input.isInvited ? { setupAvailable: false } : input;
  const steps = wizardSteps(context);
  if (!input.profileCompleted) return { steps, resumeStepIndex: 0 };
  if (!owner) return { steps, resumeStepIndex: steps.indexOf("finish") };

  const setupOpen = !input.setupStepCompleted && steps.includes("setup");
  return { steps, resumeStepIndex: steps.indexOf(setupOpen ? "setup" : firstAfterSetup(steps, input.savedStep)) };
}
