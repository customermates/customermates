import type { AuthService } from "./auth.service";
import type { Redirect } from "@/core/auth/auth-outcome";
import type { OnboardingIntentService } from "@/features/company/onboarding-intent.service";

import { BASE_ERROR_CODES } from "@better-auth/core/error";
import { APIError } from "better-auth/api";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { PASSWORD_GUESSABLE_CODE, PASSWORD_INVALID_CODE } from "@/core/auth/password-guard";
import { createZodError, zx, type Data, type Validated } from "@/core/validation/validation.utils";
import { Validate } from "@/core/decorators/validate.decorator";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { redirectTo } from "@/core/auth/auth-outcome";
import { callbackUrlSchema } from "./callback-url.schema";
import { pathWithOnboardingIntent } from "@/features/company/onboarding-intent-url";

const PasswordFieldsSchema = z.object({
  password: zx.password(),
  confirmPassword: z.string(),
  token: z.string(),
  onboardingIntent: z.string().optional(),
});

function validatePasswordMatch(data: { password: string; confirmPassword: string }, ctx: z.RefinementCtx) {
  if (data.password !== data.confirmPassword) {
    ctx.addIssue({
      code: "custom",
      params: { error: CustomErrorCode.passwordMismatch },
      path: ["confirmPassword"],
    });
  }
}

export type ResetPasswordData = Data<typeof PasswordFieldsSchema>;

type ResetPasswordRedirects = {
  error: string;
  success: string;
};

const InvocationSchema = PasswordFieldsSchema.extend({
  errorRedirect: callbackUrlSchema,
  successRedirect: callbackUrlSchema,
}).superRefine(validatePasswordMatch);
type ResetPasswordInvocation = Data<typeof InvocationSchema>;

@SystemInteractor
export class ResetPasswordInteractor {
  constructor(
    private readonly authService: AuthService,
    private readonly onboardingIntentService: OnboardingIntentService,
  ) {}

  async invoke(data: ResetPasswordData): Promise<Awaited<Validated<ResetPasswordData>> | Redirect> {
    let redirects: ResetPasswordRedirects = {
      error: "/auth/forgot-password?info=RESET_LINK_INVALID",
      success: "/auth/signin",
    };
    if (data?.onboardingIntent !== undefined) {
      const onboardingIntent = await this.onboardingIntentService.resolve(data.onboardingIntent);
      if (onboardingIntent.status === "valid") {
        redirects = {
          error: pathWithOnboardingIntent("/auth/forgot-password?info=RESET_LINK_INVALID", onboardingIntent.intent),
          success: pathWithOnboardingIntent("/auth/signin", onboardingIntent.intent),
        };
      }
    }

    return this.reset({
      ...data,
      errorRedirect: redirects.error,
      successRedirect: redirects.success,
    });
  }

  @Validate(InvocationSchema)
  private async reset(data: ResetPasswordInvocation): Promise<Awaited<Validated<ResetPasswordData>> | Redirect> {
    try {
      await this.authService.resetPassword({ newPassword: data.password, token: data.token });
    } catch (error) {
      const code = error instanceof APIError ? error.body?.code : undefined;
      if (code === BASE_ERROR_CODES.INVALID_TOKEN.code) return redirectTo(data.errorRedirect);
      if (code === PASSWORD_GUESSABLE_CODE || code === PASSWORD_INVALID_CODE) {
        const t = await getTranslations();
        const guessable = code === PASSWORD_GUESSABLE_CODE;
        return {
          ok: false,
          error: createZodError<ResetPasswordData>(
            guessable ? t("Common.errors.passwordGuessable") : t("Common.errors.passwordInvalid"),
            ["password"],
            { error: guessable ? CustomErrorCode.passwordGuessable : CustomErrorCode.passwordInvalid },
          ),
        };
      }
      throw error;
    }

    return redirectTo(data.successRedirect);
  }
}
