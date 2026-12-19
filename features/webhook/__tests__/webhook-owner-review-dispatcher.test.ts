import { describe, expect, it, vi } from "vitest";

const errorReporter = vi.hoisted(() => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock("@/core/observability/server", () => errorReporter);

import { WebhookOwnerReviewDispatcher } from "../webhook-owner-review-dispatcher";

const COMPANY = "00000000-0000-4000-8000-000000000001";

describe("WebhookOwnerReviewDispatcher", () => {
  it("hands the review of a workspace's webhook owners to a background task", async () => {
    const background = { dispatch: vi.fn(() => Promise.resolve()) };

    await new WebhookOwnerReviewDispatcher(background).schedule(COMPANY);

    expect(background.dispatch).toHaveBeenCalledExactlyOnceWith("review-webhook-owners", { companyId: COMPANY });
  });

  it("reports a failed dispatch instead of failing the change that asked for it", async () => {
    const failure = new Error("workflow world down");
    const background = { dispatch: vi.fn(() => Promise.reject(failure)) };

    await expect(new WebhookOwnerReviewDispatcher(background).schedule(COMPANY)).resolves.toBeUndefined();

    expect(errorReporter.captureException).toHaveBeenCalledWith(failure, { tags: { kind: "webhook-owner-review" } });
  });
});
