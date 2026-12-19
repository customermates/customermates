import type { ReviewWebhookOwnersPayload } from "@/features/webhook/review-webhook-owners.interactor";
import type { WorkflowTenant } from "./workflow-tenant";

import { getReviewWebhookOwnersInteractor } from "@/core/di";

import { reportFailure, toWorkflowFailure } from "./capture-failure";

const WORKFLOW_NAME = "review-webhook-owners";

export type ReviewWebhookOwnersWorkflowPayload = ReviewWebhookOwnersPayload & { tenant?: WorkflowTenant };

async function reviewStep(payload: ReviewWebhookOwnersPayload) {
  "use step";
  return getReviewWebhookOwnersInteractor().invoke(payload);
}

export async function reviewWebhookOwners(payload: ReviewWebhookOwnersWorkflowPayload): Promise<void> {
  "use workflow";
  const { tenant, ...review } = payload;
  try {
    await reviewStep(review);
  } catch (error) {
    await reportFailure(WORKFLOW_NAME, toWorkflowFailure(error), tenant);
    throw error;
  }
}
