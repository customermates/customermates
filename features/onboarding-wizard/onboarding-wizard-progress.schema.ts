import { z } from "zod";

const progressShape = {
  step: z.enum(["invite", "channel"]),
  inviteTab: z.enum(["link", "email"]),
};

export const OnboardingWizardProgressSchema = z.strictObject(progressShape);

export type OnboardingWizardProgress = z.infer<typeof OnboardingWizardProgressSchema>;

const StoredOnboardingWizardProgressSchema = z.object(progressShape);

export function readOnboardingWizardProgress(value: unknown): OnboardingWizardProgress {
  const parsed = StoredOnboardingWizardProgressSchema.safeParse(value);
  return parsed.success ? parsed.data : { step: "invite", inviteTab: "link" };
}
