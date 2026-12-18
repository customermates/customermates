import type { Validated } from "@/core/validation/validation.utils";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import { Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import type { BookingAvailability } from "./booking-availability";
import type { BookingLinkRepo } from "./booking-link.repo";
import type { CalendarWriteAccessRepo } from "./calendar-write-access.repo";

import { type WorkspaceBookingLinkList, WorkspaceBookingLinkListSchema } from "./booking.schema";
import { toBookingLinkDtos } from "./booking-link-dto";

@AllowInDemoMode
@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class GetWorkspaceBookingLinksInteractor extends AuthenticatedInteractor<void, WorkspaceBookingLinkList> {
  constructor(
    private repo: BookingLinkRepo,
    private entitlements: EntitlementService,
    private baseUrl: string,
    private availability: Pick<BookingAvailability, "busyTimeIncomplete">,
    private members: Pick<CalendarWriteAccessRepo, "listMemberCalendars" | "listHostCalendars">,
    private now: () => Date = () => new Date(),
  ) {
    super();
  }

  @ValidateOutput(WorkspaceBookingLinkListSchema)
  async invoke(): Validated<WorkspaceBookingLinkList> {
    const denied = await this.entitlements.require("messaging");
    if (denied) return denied;

    const own = `${this.user.firstName} ${this.user.lastName}`.trim();
    const rows = this.user.role?.isSystemRole
      ? await this.repo.listWorkspace()
      : (await this.repo.list()).map((row) => ({ ...row, ownerName: own }));

    const live = rows.filter((row) => row.userId === this.user.id && row.enabled && row.calendarId !== null);
    const hostCandidates = this.user.role?.isSystemRole
      ? (await this.members.listMemberCalendars())
          .filter((member) => member.userId !== this.user.id)
          .map(({ userId, name }) => ({ userId, name }))
      : [];
    const items = await toBookingLinkDtos(rows, this.baseUrl, this.members);
    const choices = await this.members.listHostCalendars([this.user.id, ...hostCandidates.map((host) => host.userId)]);

    return {
      ok: true as const,
      data: {
        hostCandidates,
        calendarChoices: choices.map(({ id, name, accountLabel, userId, hostName }) => ({
          id,
          name,
          accountLabel,
          hostUserId: userId,
          hostName,
        })),
        busyTimeIncomplete: live.length > 0 && (await this.availability.busyTimeIncomplete(live, this.now())),
        items: items.map(({ row, dto }) => ({
          ...dto,
          ownerName: row.ownerName,
          own: row.userId === this.user.id,
        })),
      },
    };
  }
}
