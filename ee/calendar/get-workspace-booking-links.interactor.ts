import type { Validated } from "@/core/validation/validation.utils";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import { Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { memberName } from "@/core/utils/member-name";

import type { BookingAvailability } from "./booking-availability";
import type { BookingLinkRepo } from "./booking-link.repo";
import type { CalendarWriteAccessRepo } from "./calendar-write-access.repo";

import { type WorkspaceBookingLinkList, WorkspaceBookingLinkListSchema } from "./booking.schema";
import { bookingHostUserIds, toBookingLinkDto } from "./booking-link-dto";
import { bookingHorizonEnd } from "./booking-rules";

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

    const now = this.now();
    const own = memberName(this.user);
    const rows = this.user.role?.isSystemRole
      ? await this.repo.listWorkspace()
      : (await this.repo.list()).map((row) => ({ ...row, ownerName: own }));

    const live = rows.filter((row) => row.userId === this.user.id && row.enabled && row.calendarId !== null);
    const hostCandidates = this.user.role?.isSystemRole
      ? (await this.members.listMemberCalendars())
          .filter((member) => member.userId !== this.user.id)
          .map(({ userId, name }) => ({ userId, name }))
      : [];
    const choiceHostIds = [this.user.id, ...hostCandidates.map((host) => host.userId)];
    const calendars = await this.members.listHostCalendars([
      ...new Set([...choiceHostIds, ...rows.flatMap(bookingHostUserIds)]),
    ]);
    const choices = calendars.filter((calendar) => choiceHostIds.includes(calendar.userId));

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
        busyTimeIncomplete: live.length > 0 && (await this.availability.busyTimeIncomplete(live, now)),
        items: rows.map((row) => ({
          ...toBookingLinkDto(row, this.baseUrl, calendars),
          ownerName: row.ownerName,
          own: row.userId === this.user.id,
          horizonEndsAt: bookingHorizonEnd(row, now).toISOString(),
        })),
      },
    };
  }
}
