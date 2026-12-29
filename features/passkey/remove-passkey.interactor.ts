import type { Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";
import type { EventService } from "@/features/event/event.service";
import type { PasskeyRepo } from "./passkey.repo";
import type { RemovePasskeyData } from "./passkey.schema";

import { z } from "zod";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { failAuthorization, failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { DomainEvent } from "@/features/event/domain-events";

import { passkeyLogin } from "./passkey-login";
import { RemovePasskeySchema } from "./passkey.schema";

@TenantInteractor()
export class RemovePasskeyInteractor extends AuthenticatedInteractor<RemovePasskeyData, string> {
  constructor(
    private readonly repo: Pick<PasskeyRepo, "deletePasskey">,
    private readonly authService: Pick<AuthService, "getInteractiveSession">,
    private readonly events: EventService,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  @Write({ input: RemovePasskeySchema, output: z.string() })
  async invoke({ id }: RemovePasskeyData): Validated<string> {
    const login = await passkeyLogin(this.authService, this.user, this.clock());
    if (!login) return failAuthorization(CustomErrorCode.permissionDenied);
    if (!login.freshSignIn) return failAuthorization(CustomErrorCode.passkeyFreshSignInRequired);

    const removed = await this.repo.deletePasskey(login.authUserId, id);
    if (!removed) return failNotFound(CustomErrorCode.passkeyNotFound);

    await this.events.publish(DomainEvent.PASSKEY_DELETED, { entityId: id, payload: { name: removed.name } });
    return { ok: true as const, data: id };
  }
}
