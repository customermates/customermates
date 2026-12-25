import type { Validated } from "@/core/validation/validation.utils";
import { z } from "zod";
import { Status, Theme } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { normalizeStoredDisplayLanguage, normalizeStoredFormattingLocale } from "@/i18n/user-locale";
import { StoredDisplayLanguageSchema, StoredFormattingLocaleSchema } from "@/features/user/user.schema";

export const UserDetailsDtoSchema = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  status: z.enum(Status),
  avatarUrl: z.string().nullable(),
  theme: z.enum(Theme),
  displayLanguage: StoredDisplayLanguageSchema,
  formattingLocale: StoredFormattingLocaleSchema,
  roleId: z.string().nullable(),
  roleName: z.string().nullable(),
  roleIsSystemRole: z.boolean(),
});

export type UserDetails = z.infer<typeof UserDetailsDtoSchema>;

@AllowInDemoMode
@TenantInteractor()
export class GetUserDetailsInteractor extends AuthenticatedInteractor<void, UserDetails> {
  @ValidateOutput(UserDetailsDtoSchema)
  // eslint-disable-next-line @typescript-eslint/require-await
  async invoke(): Validated<UserDetails> {
    const {
      id,
      firstName,
      lastName,
      email,
      status,
      avatarUrl,
      roleId,
      role,
      theme,
      displayLanguage,
      formattingLocale,
    } = this.user;

    return {
      ok: true as const,
      data: {
        id,
        firstName,
        lastName,
        email,
        status,
        avatarUrl,
        theme,
        displayLanguage: normalizeStoredDisplayLanguage(displayLanguage),
        formattingLocale: normalizeStoredFormattingLocale(formattingLocale),
        roleId,
        roleName: role?.name ?? null,
        roleIsSystemRole: role?.isSystemRole ?? false,
      },
    };
  }
}
