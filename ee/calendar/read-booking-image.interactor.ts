import type { StoredBrandLogo } from "@/features/workspace-brand/workspace-brand.repo";
import type { BookingLinkRepo } from "./booking-link.repo";

import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { BRAND_LOGO_KEY } from "@/features/workspace-brand/workspace-brand.schema";

@AllowInDemoMode
@SystemInteractor
export class ReadBookingImageInteractor {
  constructor(private readonly repo: Pick<BookingLinkRepo, "findImageByKeyUnscoped">) {}

  async invoke(input: { key: string }): Promise<StoredBrandLogo | null> {
    if (typeof input.key !== "string" || !BRAND_LOGO_KEY.test(input.key)) return null;

    return this.repo.findImageByKeyUnscoped(input.key);
  }
}
