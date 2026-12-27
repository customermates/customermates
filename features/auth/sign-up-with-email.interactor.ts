import type { AuthService } from "./auth.service";
import type { Redirect } from "@/core/auth/auth-outcome";
import type { OnboardingIntentService } from "@/features/company/onboarding-intent.service";
import type { RegisterUserRepo } from "@/features/user/register/register-user.repo";

import { z } from "zod";
import { getTranslations } from "next-intl/server";

import * as ErrorReporter from "@/core/observability/server";
import { createZodError, zx, type Data, type Validated } from "@/core/validation/validation.utils";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { SignupLastPageSchema } from "@/features/acquisition/signup-last-page";
import { EncodedSignupCampaignSchema } from "@/features/acquisition/signup-campaign";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { passwordProblem } from "@/core/validation/password-policy";
import { Validate } from "@/core/decorators/validate.decorator";
import { redirectTo } from "@/core/auth/auth-outcome";
import { callbackUrlSchema } from "./callback-url.schema";
import { refusesDisposableEmail } from "./disposable-email";
import { onboardingIntentFromPath, pathWithOnboardingIntent } from "@/features/company/onboarding-intent-url";

const Schema = z
  .object({
    email: z.email(),
    confirmEmail: z.email(),
    password: zx.password(),
    confirmPassword: z.string(),
    callbackURL: callbackUrlSchema.optional(),
    onboardingIntent: z.string().optional(),
    signupLastPage: SignupLastPageSchema.optional(),
    signupCampaign: EncodedSignupCampaignSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.email !== data.confirmEmail) {
      ctx.addIssue({
        code: "custom",
        params: { error: CustomErrorCode.emailMismatch },
        path: ["confirmEmail"],
      });
    }

    if (passwordProblem(data.password) === null && passwordProblem(data.password, data.email) === "guessable") {
      ctx.addIssue({
        code: "custom",
        params: { error: CustomErrorCode.passwordGuessable },
        path: ["password"],
      });
    }

    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: "custom",
        params: { error: CustomErrorCode.passwordMismatch },
        path: ["confirmPassword"],
      });
    }
  });
export type EmailSignUpData = Data<typeof Schema>;

@SystemInteractor
export class SignUpWithEmailInteractor {
  constructor(
    private authService: AuthService,
    private onboardingIntentService: OnboardingIntentService,
    private logins: Pick<
      RegisterUserRepo,
      "deleteUnconfirmedPasswordLoginUnscoped" | "recordSignupAttributionUnscoped"
    >,
  ) {}

  async invoke(data: EmailSignUpData): Promise<Awaited<Validated<EmailSignUpData>> | Redirect> {
    if (data?.onboardingIntent !== undefined) {
      const invitation = await this.onboardingIntentService.resolve(data.onboardingIntent);
      if (invitation.status !== "valid" || invitation.type !== "invitation") {
        const errorMessage = invitation.status === "invalid" ? invitation.errorMessage : "invalidOnboardingIntent";
        return redirectTo(`/auth/error?type=${errorMessage}`);
      }

      return this.signUp({ ...data, callbackURL: pathWithOnboardingIntent("/auth/invitation", invitation.intent) });
    }

    return this.signUp(data);
  }

  @Validate(Schema)
  private async signUp(data: EmailSignUpData): Promise<Awaited<Validated<EmailSignUpData>> | Redirect> {
    if (refusesDisposableEmail(data.email)) {
      const t = await getTranslations();
      return {
        ok: false,
        error: createZodError<EmailSignUpData>(t("Common.errors.disposableEmail"), ["email"], {
          error: CustomErrorCode.disposableEmail,
        }),
      };
    }

    if (this.authService.writesCodesToTheLog()) await this.logins.deleteUnconfirmedPasswordLoginUnscoped(data.email);

    const res = await this.authService.registerWithEmail({
      email: data.email,
      name: data.email,
      password: data.password,
      callbackURL: data.callbackURL,
    });

    if (!res.ok) {
      const t = await getTranslations();
      const error = createZodError<EmailSignUpData>(t(`Common.errors.${res.error}`));
      return {
        ok: false,
        error,
      };
    }

    if (await this.authService.authUserExists(res.user.id)) await this.recordAttribution(res.user.id, data);
    else await this.sendSignInLinkToExistingAccount(data);

    await this.authService.rememberPendingSignup({
      email: data.email,
      authUserId: res.user.id,
      callbackURL: data.callbackURL,
    });
    const onboardingIntent = onboardingIntentFromPath(data.callbackURL);
    return redirectTo(
      onboardingIntent.status === "valid"
        ? pathWithOnboardingIntent("/auth/verify-email", onboardingIntent.intent)
        : "/auth/verify-email",
    );
  }

  private async recordAttribution(authUserId: string, data: EmailSignUpData) {
    if (!data.signupLastPage && !data.signupCampaign) return;
    try {
      await this.logins.recordSignupAttributionUnscoped(authUserId, {
        lastPage: data.signupLastPage,
        campaign: data.signupCampaign,
      });
    } catch (error) {
      ErrorReporter.captureException(error);
    }
  }

  private async sendSignInLinkToExistingAccount(data: EmailSignUpData) {
    try {
      await this.authService.requestMagicLink({ email: data.email, callbackURL: data.callbackURL });
    } catch (error) {
      ErrorReporter.captureException(error);
    }
  }
}
