import type { EventVia } from "@/core/types/event-via";
import type { Action, Locale, Resource, Status, Theme } from "@/generated/prisma";

export type TenantUserRole = {
  id: string;
  name: string;
  description: string | null;
  isSystemRole: boolean;
  createdAt: Date;
  updatedAt: Date;
  permissions: { id: string; resource: Resource; action: Action }[];
};

export type TenantUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roleId: string | null;
  status: Status;
  avatarUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
  companyId: string;
  displayLanguage: Locale;
  formattingLocale: Locale;
  theme: Theme;
  agreeToTerms: boolean;
  lastActiveAt: Date | null;
  onboardingWizardCompletedAt: Date | null;
  onboardingWikiStepCompletedAt: Date | null;
  role: TenantUserRole | null;
  company?: { slug: string };
  via?: EventVia | null;
};
