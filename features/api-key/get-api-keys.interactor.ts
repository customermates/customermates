import type { Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";

import { z } from "zod";
import { Resource } from "@/generated/prisma";

import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

export const ApiKeyDtoSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  start: z.string().nullish(),
  createdAt: z.date(),
  expiresAt: z.date().nullable(),
  lastRequest: z.date().nullable(),
});

export type ApiKey = z.infer<typeof ApiKeyDtoSchema>;

@AllowInDemoMode
@TenantInteractor({ resource: Resource.api, read: "all" })
export class GetApiKeysInteractor extends AuthenticatedInteractor<void, ApiKey[]> {
  constructor(private readonly authService: AuthService) {
    super();
  }

  @ValidateOutput(ApiKeyDtoSchema)
  async invoke(): Validated<ApiKey[]> {
    const keys = await this.authService.listApiKeys(this.companyId);

    return {
      ok: true,
      data: keys.map((key) => ({
        id: key.id,
        name: key.name,
        start: key.start ?? null,
        createdAt: key.createdAt,
        expiresAt: key.expiresAt,
        lastRequest: key.lastRequest,
      })),
    };
  }
}
