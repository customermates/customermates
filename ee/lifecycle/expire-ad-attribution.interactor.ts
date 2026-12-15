import type { ExpireAdAttributionRepo } from "./expire-ad-attribution.repo";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";

@SystemInteractor
export class ExpireAdAttributionInteractor {
  constructor(private readonly repo: ExpireAdAttributionRepo) {}

  async invoke(now = new Date()): Promise<number> {
    return this.repo.expireAdAttributionUnscoped(now);
  }
}
