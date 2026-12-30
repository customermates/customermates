import type { Validated } from "@/core/validation/validation.utils";
import type { SubscriptionList } from "./calendar-subscription.schema";
import type { CalendarSubscriptionRepo } from "./planner.repo";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import { calendarSubscriptionList, SubscriptionListSchema } from "./calendar-subscription.schema";

@AllowInDemoMode
@TenantInteractor()
export class GetCalendarSubscriptionsInteractor extends AuthenticatedInteractor<void, SubscriptionList> {
  constructor(private repo: Pick<CalendarSubscriptionRepo, "list">) {
    super();
  }

  @ValidateOutput(SubscriptionListSchema)
  async invoke(): Validated<SubscriptionList> {
    return { ok: true, data: calendarSubscriptionList(await this.repo.list()) };
  }
}
