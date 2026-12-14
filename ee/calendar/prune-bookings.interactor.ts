import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { pruneInBatches } from "@/core/utils/prune-in-batches";
import { DAY_MS } from "@/core/utils/date";

import type { BookingReservationRepo } from "./booking-reservation.repo";

export const BOOKING_RETENTION_DAYS = 90;

@SystemInteractor
export class PruneBookingsInteractor {
  constructor(private repo: Pick<BookingReservationRepo, "deleteExpiredUnscoped">) {}

  async invoke(args: { now?: Date } = {}): Promise<{ pruned: number }> {
    const now = args.now ?? new Date();
    const endedBefore = new Date(now.getTime() - BOOKING_RETENTION_DAYS * DAY_MS);
    const abandonedBefore = new Date(now.getTime() - DAY_MS);
    return {
      pruned: await pruneInBatches((limit) => this.repo.deleteExpiredUnscoped({ endedBefore, abandonedBefore }, limit)),
    };
  }
}
