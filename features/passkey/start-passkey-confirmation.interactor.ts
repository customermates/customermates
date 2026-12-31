import type { Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";
import type { PasskeyCeremonyService } from "./passkey-ceremony.service";
import type { PasskeyRepo } from "./passkey.repo";
import type { PasskeyConfirmationOptions } from "./passkey.schema";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Transaction } from "@/core/decorators/transaction.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { failAuthorization } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { passkeyLogin } from "./passkey-login";
import { PASSKEY_CHALLENGE_MS, PasskeyCeremonyOptionsSchema } from "./passkey.schema";

@TenantInteractor()
export class StartPasskeyConfirmationInteractor extends AuthenticatedInteractor<
  void,
  PasskeyConfirmationOptions | null
> {
  constructor(
    private readonly repo: Pick<PasskeyRepo, "findPasskeysOfLogin" | "saveChallenge">,
    private readonly authService: Pick<AuthService, "getInteractiveSession">,
    private readonly ceremony: Pick<PasskeyCeremonyService, "confirmationOptions">,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  @Transaction
  @ValidateOutput(PasskeyCeremonyOptionsSchema)
  async invoke(): Validated<PasskeyConfirmationOptions | null> {
    const now = this.clock();
    const login = await passkeyLogin(this.authService, this.user, now);
    if (!login) return failAuthorization(CustomErrorCode.permissionDenied);

    const passkeys = await this.repo.findPasskeysOfLogin(login.authUserId);
    if (!passkeys.length) return { ok: true as const, data: null };

    const options = await this.ceremony.confirmationOptions(passkeys);
    await this.repo.saveChallenge(
      login.sessionId,
      "confirmation",
      options.challenge,
      new Date(now.getTime() + PASSKEY_CHALLENGE_MS),
    );
    return { ok: true as const, data: options };
  }
}
