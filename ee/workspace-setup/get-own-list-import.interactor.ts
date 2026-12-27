import type { Validated } from "@/core/validation/validation.utils";
import type { OwnListImport } from "./own-list-import";

import { z } from "zod";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

const OwnListImportPathSchema = z.string().nullable();

@AllowInDemoMode
@TenantInteractor()
export class GetOwnListImportInteractor extends AuthenticatedInteractor<void, string | null> {
  constructor(private ownList: Pick<OwnListImport, "path">) {
    super();
  }

  @ValidateOutput(OwnListImportPathSchema)
  async invoke(): Validated<string | null> {
    return { ok: true as const, data: await this.ownList.path() };
  }
}
