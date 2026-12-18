export abstract class CompleteOnboardingWizardRepo {
  abstract markOnboardingWizardCompleted(args: { userId: string }): Promise<void>;
}
