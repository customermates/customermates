import type { Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";
import type { EventService } from "@/features/event/event.service";
import type { PasskeyCeremonyService } from "./passkey-ceremony.service";
import type { PasskeyRepo } from "./passkey.repo";
import type { FinishPasskeyRegistrationData, PasskeyDto } from "./passkey.schema";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { Write } from "@/core/decorators/write.decorator";
import { failAuthorization, failConflict } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { DomainEvent } from "@/features/event/domain-events";

import { passkeyLogin } from "./passkey-login";
import { FinishPasskeyRegistrationSchema, PASSKEY_LIMIT, PasskeySchema } from "./passkey.schema";

@TenantInteractor()
export class FinishPasskeyRegistrationInteractor extends AuthenticatedInteractor<
  FinishPasskeyRegistrationData,
  PasskeyDto
> {
  constructor(
    private readonly repo: Pick<PasskeyRepo, "findPasskeysOfLogin" | "takeChallenge" | "holdSession" | "createPasskey">,
    private readonly authService: Pick<AuthService, "getInteractiveSession">,
    private readonly ceremony: Pick<PasskeyCeremonyService, "registered" | "refusal">,
    private readonly events: EventService,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  @Write({ input: FinishPasskeyRegistrationSchema, output: PasskeySchema, tx: false })
  async invoke({ name, response }: FinishPasskeyRegistrationData): Validated<PasskeyDto> {
    const now = this.clock();
    const login = await passkeyLogin(this.authService, this.user, now);
    if (!login) return failAuthorization(CustomErrorCode.permissionDenied);
    if (!login.freshSignIn) return failAuthorization(CustomErrorCode.passkeyFreshSignInRequired);

    const challenge = await this.repo.takeChallenge(login.sessionId, "registration", now);
    const registered = challenge ? await this.ceremony.registered(response, challenge) : null;
    if (!registered) return failConflict(this.ceremony.refusal(response));

    return runInTransaction(async (): Validated<PasskeyDto> => {
      if (!(await this.repo.holdSession(login.sessionId))) return failAuthorization(CustomErrorCode.permissionDenied);

      const passkeys = await this.repo.findPasskeysOfLogin(login.authUserId);
      if (passkeys.length >= PASSKEY_LIMIT)
        return failConflict(CustomErrorCode.passkeyLimitReached, [], { limit: PASSKEY_LIMIT });

      const passkey = await this.repo.createPasskey(login.authUserId, { ...registered, name });
      if (!passkey) return failConflict(CustomErrorCode.passkeyNotAccepted);

      await this.events.publish(DomainEvent.PASSKEY_CREATED, { entityId: passkey.id, payload: { name } });
      return {
        ok: true as const,
        data: {
          id: passkey.id,
          name: passkey.name,
          createdAt: passkey.createdAt,
          lastUsedAt: passkey.lastUsedAt,
        },
      };
    });
  }
}
