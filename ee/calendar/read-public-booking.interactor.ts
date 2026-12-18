import { renderToken } from "@/core/network/public-submit-guard";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";

import type { BookingVideoShown } from "./booking.schema";
import type { MeetingRecordService } from "./meeting-record.service";
import type { OpenBookingLink, PublicBookingAccess } from "./public-booking-access";

import { bookingBrand, bookingIdentity } from "./booking-appearance";
import { type PublicBookingPageResult, PublicBookingQuerySchema } from "./booking.schema";
import { bookingHorizonEnd } from "./booking-availability";
import { PUBLIC_BOOKING_UNAVAILABLE } from "./public-booking-access";
import { publicQuestions } from "./public-booking-questions";

export function bookingVideoShown(
  link: Pick<OpenBookingLink, "withVideo" | "showVideo" | "usableHosts">,
): BookingVideoShown {
  if (!link.withVideo || !link.showVideo) return null;
  const providers = new Set(link.usableHosts.map((host) => host.calendar.provider));
  if (providers.size !== 1) return "video";
  const [provider] = providers;

  return provider === "google" || provider === "outlook" ? provider : "video";
}

export function openLinkIdentity(link: OpenBookingLink) {
  const single = link.usableHosts.length === 1 ? link.usableHosts[0] : null;
  const candidate = single ? link.hostCandidates.find((host) => host.userId === single.userId) : null;

  return bookingIdentity({
    ...link,
    hostName: single?.name ?? link.hostName,
    hostAvatarUrl: candidate ? candidate.avatarUrl : link.hostAvatarUrl,
    team: link.usableHosts.length > 1,
  });
}

@SystemInteractor
export class ReadPublicBookingInteractor {
  constructor(
    private access: PublicBookingAccess,
    private records: Pick<MeetingRecordService, "loadModel">,
  ) {}

  async invoke(input: unknown): Promise<PublicBookingPageResult> {
    const query = PublicBookingQuerySchema.safeParse(input);
    if (!query.success) return PUBLIC_BOOKING_UNAVAILABLE;

    return this.access.open(
      query.data.token,
      query.data.visitor,
      async (link): Promise<PublicBookingPageResult> => ({
        status: "available",
        page: {
          title: link.title,
          description: link.description,
          durationMinutes: link.durationMinutes,
          horizonDays: link.horizonDays,
          horizonEndsAt: bookingHorizonEnd(link, this.access.now()).toISOString(),
          timeZone: link.timeZone,
          identity: openLinkIdentity(link),
          showDuration: link.showDuration,
          video: bookingVideoShown(link),
          questions: publicQuestions(link.recordTypeId ? await this.records.loadModel() : null, link),
          renderToken: renderToken(link.id, this.access.now(), this.access.authSecret, query.data.visitor),
          brand: bookingBrand(link, link.brand),
        },
      }),
    );
  }
}
