export abstract class WebhookOwnerReviewScheduler {
  abstract schedule(companyId: string): Promise<void>;
}
