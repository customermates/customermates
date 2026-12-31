import type { Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";
import type { PasskeyCeremonyService } from "./passkey-ceremony.service";
import type { PasskeyRepo } from "./passkey.repo";
import type { PasskeyRegistrationOptions, StartPasskeyRegistrationData } from "./passkey.schema";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { failAuthorization, failConflict } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { passkeyLogin } from "./passkey-login";
import {
  PASSKEY_CHALLENGE_MS,
  PASSKEY_LIMIT,
  PasskeyCeremonyOptionsSchema,
  StartPasskeyRegistrationSchema,
} from "./passkey.schema";

@TenantInteractor()
export class StartPasskeyRegistrationInteractor extends AuthenticatedInteractor<
  StartPasskeyRegistrationData,
  PasskeyRegistrationOptions
> {
  constructor(
    private readonly repo: Pick<PasskeyRepo, "findPasskeysOfLogin" | "saveChallenge">,
    private readonly authService: Pick<AuthService, "getInteractiveSession">,
    private readonly ceremony: Pick<PasskeyCeremonyService, "registrationOptions">,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  @Write({ input: StartPasskeyRegistrationSchema, output: PasskeyCeremonyOptionsSchema })
  async invoke(_data: StartPasskeyRegistrationData): Validated<PasskeyRegistrationOptions> {
    const now = this.clock();
    const login = await passkeyLogin(this.authService, this.user, now);
    if (!login) return failAuthorization(CustomErrorCode.permissionDenied);
    if (!login.freshSignIn) return failAuthorization(CustomErrorCode.passkeyFreshSignInRequired);

    const passkeys = await this.repo.findPasskeysOfLogin(login.authUserId);
    if (passkeys.length >= PASSKEY_LIMIT)
      return failConflict(CustomErrorCode.passkeyLimitReached, [], { limit: PASSKEY_LIMIT });

    const options = await this.ceremony.registrationOptions(login, passkeys);
    await this.repo.saveChallenge(
      login.sessionId,
      "registration",
      options.challenge,
      new Date(now.getTime() + PASSKEY_CHALLENGE_MS),
    );
    return { ok: true as const, data: options };
  }
}
