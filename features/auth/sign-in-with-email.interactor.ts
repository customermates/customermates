import type { Data, Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "./auth.service";
import type { Redirect } from "@/core/auth/auth-outcome";

import { z } from "zod";
import { getTranslations } from "next-intl/server";

import { redirectTo, isRedirect } from "@/core/auth/auth-outcome";
import { callbackUrlSchema } from "./callback-url.schema";
import { Validate } from "@/core/decorators/validate.decorator";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { createZodError, PASSWORD_MIN_LENGTH } from "@/core/validation/validation.utils";
import { onboardingIntentFromPath, pathWithOnboardingIntent } from "@/features/company/onboarding-intent-url";
import { pathWithWayBack, signUpWayBack } from "./sign-up-way-back";

const Schema = z.object({
  email: z.email(),
  password: z.string().superRefine((password, ctx) => {
    if (password.length < PASSWORD_MIN_LENGTH)
      ctx.addIssue({ code: "custom", params: { error: CustomErrorCode.invalidCredentials } });
  }),
  rememberMe: z.boolean(),
  callbackURL: callbackUrlSchema.optional(),
});
export type EmailSignInData = Data<typeof Schema>;

@SystemInteractor
export class SignInWithEmailInteractor {
  constructor(private readonly authService: AuthService) {}

  @Validate(Schema)
  async invoke(data: EmailSignInData): Promise<Awaited<Validated<EmailSignInData>> | Redirect> {
    const res = await this.authService.signInWithEmail({
      email: data.email,
      password: data.password,
      rememberMe: data.rememberMe,
      callbackURL: data.callbackURL,
    });

    if (isRedirect(res)) return res;

    if (!res.ok) {
      if (res.error === CustomErrorCode.emailNotVerified) {
        const onboardingIntent = onboardingIntentFromPath(data.callbackURL);
        if (onboardingIntent.status === "invalid") return redirectTo("/auth/error?type=invalidOnboardingIntent");
        return redirectTo(
          onboardingIntent.status === "valid"
            ? pathWithOnboardingIntent("/auth/verify-email", onboardingIntent.intent)
            : pathWithWayBack("/auth/verify-email", signUpWayBack(data.callbackURL)),
        );
      }
      const t = await getTranslations();
      const error = createZodError<EmailSignInData>(t(`Common.errors.${res.error}`));

      return {
        ok: false,
        error,
      };
    }

    return redirectTo(data.callbackURL ?? "/");
  }
}
