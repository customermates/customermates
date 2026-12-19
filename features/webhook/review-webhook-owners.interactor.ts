import type { WebhookOwnerGuard } from "./webhook-owner-guard";

import { z } from "zod";

import { Enforce } from "@/core/decorators/enforce.decorator";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";

const Schema = z.object({ companyId: z.uuid() });
export type ReviewWebhookOwnersPayload = z.infer<typeof Schema>;

@SystemInteractor
export class ReviewWebhookOwnersInteractor {
  constructor(private readonly owners: Pick<WebhookOwnerGuard, "review">) {}

  @Enforce(Schema)
  async invoke(input: ReviewWebhookOwnersPayload): Promise<{ paused: number }> {
    const paused = await runInTransaction(() => this.owners.review(input.companyId), { companyId: input.companyId });
    return { paused: paused.length };
  }
}
