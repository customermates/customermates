import type { Validated } from "@/core/validation/validation.utils";
import type { BrandLogoWrite, WorkspaceBrandRepo } from "./workspace-brand.repo";
import type { SaveWorkspaceBrandData, WorkspaceBrand } from "./workspace-brand.schema";

import { Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";

import { decodeBrandImage } from "./brand-image-upload";
import { NO_BRAND, SaveWorkspaceBrandSchema, WorkspaceBrandSchema, publicBrand } from "./workspace-brand.schema";

@TenantInteractor({ resource: Resource.company, manage: "update" })
export class SaveWorkspaceBrandInteractor extends AuthenticatedInteractor<SaveWorkspaceBrandData, WorkspaceBrand> {
  constructor(private readonly repo: Pick<WorkspaceBrandRepo, "save">) {
    super();
  }

  @Write({ input: SaveWorkspaceBrandSchema, output: WorkspaceBrandSchema })
  async invoke(data: SaveWorkspaceBrandData): Validated<WorkspaceBrand> {
    let logo: BrandLogoWrite | null | undefined = data.logo === null ? null : undefined;

    if (typeof data.logo === "string") {
      const decoded = decodeBrandImage(data.logo, "logo", this.user);
      if ("failure" in decoded) return decoded.failure;
      logo = decoded.image;
    }

    const saved = await this.repo.save({
      ...(data.accentColor === undefined ? {} : { accentColor: data.accentColor }),
      ...(logo === undefined ? {} : { logo }),
    });

    return { ok: true as const, data: publicBrand(saved) ?? NO_BRAND };
  }
}
