import type { AuthService } from "./auth.service";

import { z } from "zod";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { EMAIL_CODE_PATTERN, emailCodeDigits, type VerifyEmailCodeResult } from "./email-code";
import { signUpWayBack } from "./sign-up-way-back";

const Schema = z.object({ code: z.string().max(64) });

export type VerifyEmailCodeData = z.input<typeof Schema>;

@SystemInteractor
export class VerifyEmailCodeInteractor {
  constructor(private readonly authService: AuthService) {}

  async invoke(data: VerifyEmailCodeData): Promise<VerifyEmailCodeResult> {
    const parsed = Schema.safeParse(data);
    const code = parsed.success ? emailCodeDigits(parsed.data.code) : "";

    const session = await this.authService.getInteractiveSession();
    if (session?.user.emailVerified) return { ok: true };
    const signup = session ? null : await this.authService.pendingSignup();
    const email = session?.user.email ?? signup?.email;
    if (!email) return { ok: false, error: "signedOut" };
    if (!EMAIL_CODE_PATTERN.test(code)) return { ok: false, error: "invalid" };
    if (signup && !(await this.authService.isFreshPendingSignup(signup))) return { ok: false, error: "invalid" };

    const result = await this.authService.verifyEmailCode(email, code);
    if (!result.ok || !signup) return result;
    await this.authService.forgetPendingSignup();
    const next = signUpWayBack(signup.callbackURL);
    return next ? { ok: true, next } : result;
  }
}
