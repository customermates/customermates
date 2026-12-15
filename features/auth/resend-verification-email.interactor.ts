import type { AuthService } from "./auth.service";
import type { SendEmailCodeResult } from "./email-code";

import * as ErrorReporter from "@/core/observability/server";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";

@SystemInteractor
export class ResendVerificationEmailInteractor {
  constructor(private readonly authService: AuthService) {}

  async invoke(): Promise<SendEmailCodeResult> {
    const session = await this.authService.getInteractiveSession();
    if (session?.user.emailVerified) return { ok: true };

    try {
      const sessionEmail = session?.user.email;
      if (sessionEmail) {
        const outcome = await this.authService.sendVerificationCode(sessionEmail);
        return outcome === "sent" ? { ok: true } : { ok: false, error: "rateLimited" };
      }

      const pendingEmail = await this.authService.pendingSignupEmail();
      if (!pendingEmail) return { ok: false, error: "signedOut" };
      const outcome = await this.authService.sendPendingSignupCode(pendingEmail);
      return outcome === "sent" ? { ok: true } : { ok: false, error: "rateLimited" };
    } catch (error) {
      ErrorReporter.captureException(error);
      return { ok: false, error: "failed" };
    }
  }
}
