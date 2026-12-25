import type { Data } from "@/core/validation/validation.utils";
import type { TenantUser } from "@/core/types/tenant-user";

import { z } from "zod";
import { Status, Locale, Theme } from "@/generated/prisma";

import { RoleDtoSchema } from "@/features/role/role.schema";
import { DISPLAY_LANGUAGE_VALUES, FORMATTING_LOCALE_VALUES } from "@/i18n/user-locale";

export const StoredDisplayLanguageSchema = z.enum(DISPLAY_LANGUAGE_VALUES);
export const StoredFormattingLocaleSchema = z.enum(FORMATTING_LOCALE_VALUES);

export const UserDtoSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  firstName: z.string(),
  lastName: z.string(),
  roleId: z.uuid().nullable(),
  status: z.enum(Status),
  avatarUrl: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const MemberDtoSchema = UserDtoSchema.extend({
  leftAt: z.date().nullable(),
  pausedByPlanAt: z.date().nullable().optional(),
});

export type MemberDto = Data<typeof MemberDtoSchema>;

export const UserByIdResponseSchema = z.object({
  user: MemberDtoSchema.nullable(),
});

export const TenantUserSchema = UserDtoSchema.extend({
  companyId: z.string(),
  displayLanguage: z.enum(Locale),
  formattingLocale: z.enum(Locale),
  theme: z.enum(Theme),
  agreeToTerms: z.boolean(),
  lastActiveAt: z.date().nullable(),
  onboardingWizardCompletedAt: z.date().nullable(),
  onboardingWikiStepCompletedAt: z.date().nullable(),
  role: RoleDtoSchema.nullable(),
  company: z.object({ slug: z.string() }).optional(),
}) satisfies z.ZodType<Omit<TenantUser, "via">>;

export type { TenantUser };
