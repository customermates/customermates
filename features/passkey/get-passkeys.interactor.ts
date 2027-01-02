import type { Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";
import type { PasskeyRepo } from "./passkey.repo";
import type { Passkeys } from "./passkey.schema";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import { passkeyLogin } from "./passkey-login";
import { PasskeysSchema } from "./passkey.schema";

@AllowInDemoMode
@TenantInteractor()
export class GetPasskeysInteractor extends AuthenticatedInteractor<void, Passkeys> {
  constructor(
    private readonly repo: Pick<PasskeyRepo, "findPasskeysOfLogin">,
    private readonly authService: Pick<AuthService, "getInteractiveSession">,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  @ValidateOutput(PasskeysSchema)
  async invoke(): Validated<Passkeys> {
    const login = await passkeyLogin(this.authService, this.user, this.clock());
    if (!login) return { ok: true as const, data: { passkeys: [], freshSignIn: false } };

    const passkeys = await this.repo.findPasskeysOfLogin(login.authUserId);
    return {
      ok: true as const,
      data: {
        passkeys: passkeys.map(({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt })),
        freshSignIn: login.freshSignIn,
      },
    };
  }
}
