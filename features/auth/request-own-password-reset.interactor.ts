import type { AuthService } from "./auth.service";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";

@SystemInteractor
export class RequestOwnPasswordResetInteractor {
  constructor(private readonly authService: AuthService) {}

  async invoke(): Promise<{ sentTo: string | null }> {
    const session = await this.authService.getInteractiveSession();
    if (!session) return { sentTo: null };

    await this.authService.requestPasswordReset(session.user.email);
    return { sentTo: session.user.email };
  }
}
