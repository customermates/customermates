import type { Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";
import type { PasskeyCeremonyService } from "./passkey-ceremony.service";
import type { PasskeyRepo } from "./passkey.repo";
import type { FinishPasskeyConfirmationData } from "./passkey.schema";

import { z } from "zod";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { Write } from "@/core/decorators/write.decorator";
import { failAuthorization, failConflict } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { passkeyLogin } from "./passkey-login";
import { FinishPasskeyConfirmationSchema } from "./passkey.schema";

@TenantInteractor()
export class FinishPasskeyConfirmationInteractor extends AuthenticatedInteractor<FinishPasskeyConfirmationData, true> {
  constructor(
    private readonly repo: Pick<PasskeyRepo, "findPasskeysOfLogin" | "takeChallenge" | "saveConfirmation">,
    private readonly authService: Pick<AuthService, "getInteractiveSession">,
    private readonly ceremony: Pick<PasskeyCeremonyService, "confirmedCounter" | "refusal">,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  @Write({ input: FinishPasskeyConfirmationSchema, output: z.literal(true), tx: false })
  async invoke({ response }: FinishPasskeyConfirmationData): Validated<true> {
    const now = this.clock();
    const login = await passkeyLogin(this.authService, this.user, now);
    if (!login) return failAuthorization(CustomErrorCode.permissionDenied);

    const challenge = await this.repo.takeChallenge(login.sessionId, "confirmation", now);
    const passkeys = await this.repo.findPasskeysOfLogin(login.authUserId);
    const passkey = passkeys.find((candidate) => candidate.credentialId === response.id);
    if (!passkey || !challenge) return failConflict(CustomErrorCode.passkeyNotAccepted);

    const counter = await this.ceremony.confirmedCounter(response, challenge, passkey);
    if (counter === null) return failConflict(this.ceremony.refusal(response));

    return runInTransaction(async (): Validated<true> => {
      const saved = await this.repo.saveConfirmation(login, { passkeyId: passkey.id, confirmedAt: now }, counter);
      return saved ? { ok: true as const, data: true } : failAuthorization(CustomErrorCode.permissionDenied);
    });
  }
}
