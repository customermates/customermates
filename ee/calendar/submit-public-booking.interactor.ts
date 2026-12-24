import type { EventService } from "@/features/event/event.service";
import type { FormSubmittedPayload } from "@/features/event/external-trigger-events";
import type { RecordRef } from "@/features/records/record-model.schema";

import { randomBytes } from "node:crypto";

import * as ErrorReporter from "@/core/observability/server";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { looksAutomated, renderTokenIssuedTo, visitorHash } from "@/core/network/public-submit-guard";
import { stripControlCharacters } from "@/core/utils/strip-control-characters";
import { DomainEvent } from "@/features/event/domain-events";
import { coerceAnswers } from "@/features/records/record-value-coercion";
import { isAppLocale } from "@/i18n/locale-registry";

import type { BookingAnnouncer } from "./booking-announcer";
import type { BookingAvailability } from "./booking-availability";
import type { BookingMailer } from "./booking-mailer";
import type { BookingReservationRepo } from "./booking-reservation.repo";
import type { CalendarEventLinkRepo } from "./calendar-event-link.repo";
import type { CalendarEventWriter } from "./calendar-event-writer";
import type { MeetingRecordService } from "./meeting-record.service";
import type { OpenBookingLink, PublicBookingAccess, UsableHost } from "./public-booking-access";

import {
  type PublicBookingSubmitResult,
  type SubmitPublicBookingData,
  BOOKING_OPEN_PER_EMAIL,
  BOOKING_PER_LINK_PER_DAY,
  BOOKING_PER_VISITOR_PER_HOUR,
  SubmitPublicBookingSchema,
} from "./booking.schema";
import { orderHostsForBooking } from "./booking-assignment";
import { bookingInvitation, bookingManageUrl } from "./booking-invitation";
import { publicQuestions } from "./public-booking-questions";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@/core/utils/date";

const OPEN_BOOKINGS_RETRY_SECONDS = 3600;
const VISITOR_RETRY_SECONDS = 600;
const LINK_RETRY_SECONDS = 3600;
const MANAGE_TOKEN_BYTES = 18;

export type PublicBookingTexts = { manageLine: string };

type Booked = Extract<PublicBookingSubmitResult, { status: "booked" }>;
type Answers = ReturnType<typeof coerceAnswers>;
type HostOutcome = Booked | "taken" | "failed";

async function safely<T>(kind: string, work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    ErrorReporter.captureException(error, { tags: { kind } });
    return null;
  }
}

function isRef(value: RecordRef | null): value is RecordRef {
  return value !== null;
}

function withoutControlCharacters(answers: SubmitPublicBookingData["answers"]): SubmitPublicBookingData["answers"] {
  return Object.fromEntries(
    Object.entries(answers).map(([fieldId, value]) => [
      fieldId,
      typeof value === "string"
        ? stripControlCharacters(value)
        : Array.isArray(value)
          ? value.map(stripControlCharacters)
          : value,
    ]),
  );
}

function refusedField([field = "", questionId = field]: PropertyKey[]): string {
  return String(field === "answers" ? questionId : field);
}

@SystemInteractor
export class SubmitPublicBookingInteractor {
  constructor(
    private access: PublicBookingAccess,
    private availability: BookingAvailability,
    private reservations: BookingReservationRepo,
    private writer: CalendarEventWriter,
    private links: CalendarEventLinkRepo,
    private records: MeetingRecordService,
    private events: Pick<EventService, "publish">,
    private announcer: Pick<BookingAnnouncer, "notifyHost">,
    private baseUrl: string,
    private mailer: Pick<BookingMailer, "send">,
  ) {}

  async invoke(input: unknown, texts: PublicBookingTexts = { manageLine: "" }): Promise<PublicBookingSubmitResult> {
    const parsed = SubmitPublicBookingSchema.safeParse(input);
    if (!parsed.success) {
      return {
        status: "invalid",
        fields: [...new Set(parsed.error.issues.map((issue) => refusedField(issue.path)))],
      };
    }
    if (parsed.data.website.trim()) return { status: "unavailable" };
    const name = stripControlCharacters(parsed.data.name).trim();
    if (!name) return { status: "invalid", fields: ["name"] };
    const data = { ...parsed.data, name, answers: withoutControlCharacters(parsed.data.answers) };

    return this.access.open(data.token, data.visitor, (link) => this.book(link, data, texts), "afterSpamChecks");
  }

  private async book(
    link: OpenBookingLink,
    data: SubmitPublicBookingData,
    texts: PublicBookingTexts,
  ): Promise<PublicBookingSubmitResult> {
    const now = this.access.now();
    const startsAt = new Date(data.startsAt);
    const automated = looksAutomated({
      honeypot: data.website,
      renderToken: data.renderToken,
      subjectId: link.id,
      now,
      authSecret: this.access.authSecret,
    });
    if (automated || !renderTokenIssuedTo(data.renderToken, data.visitor, this.access.authSecret))
      return { status: "unavailable" };
    const limited = this.access.admitLink(link.token);
    if (limited) return limited;

    const hostIds = link.usableHosts.map((host) => host.userId);
    const free = await this.availability.openHosts(link, hostIds, now, startsAt);
    if (!free.length) return { status: "slotTaken" };

    const model = link.recordTypeId ? await this.records.loadModel() : null;
    const questions = publicQuestions(model, link);
    const answers = coerceAnswers(questions, link.recordTypeId ?? "", model?.fields ?? [], data.answers);
    const invalid = Object.keys(answers.errors);
    if (invalid.length) return { status: "invalid", fields: invalid };
    if ((await this.reservations.countOpenForEmail(link.id, data.email, now)) >= BOOKING_OPEN_PER_EMAIL)
      return { status: "rateLimited", retryAfterSeconds: OPEN_BOOKINGS_RETRY_SECONDS };
    const ipHash = visitorHash(data.visitor, this.access.authSecret);
    const hourAgo = new Date(now.getTime() - HOUR_MS);
    if (
      ipHash &&
      (await this.reservations.countForVisitorSince(link.id, ipHash, hourAgo)) >= BOOKING_PER_VISITOR_PER_HOUR
    )
      return { status: "rateLimited", retryAfterSeconds: VISITOR_RETRY_SECONDS };
    const dayAgo = new Date(now.getTime() - DAY_MS);
    if ((await this.reservations.countForLinkSince(link.id, dayAgo)) >= BOOKING_PER_LINK_PER_DAY)
      return { status: "rateLimited", retryAfterSeconds: LINK_RETRY_SECONDS };

    const ordered = orderHostsForBooking(free, await this.reservations.hostLoads(link.id, now), hostIds);
    let failed = false;
    for (const hostId of ordered) {
      const host = link.usableHosts.find((item) => item.userId === hostId);
      if (!host) continue;
      const outcome = await this.access.asHost(
        hostId,
        () => this.bookWith(link, host, data, answers, ipHash, texts),
        this.access.visitorVia(link),
      );
      if (outcome === null || outcome === "taken") continue;
      if (outcome === "failed") {
        failed = true;
        continue;
      }

      return outcome;
    }

    return failed ? { status: "unavailable" } : { status: "slotTaken" };
  }

  private async bookWith(
    link: OpenBookingLink,
    host: UsableHost,
    data: SubmitPublicBookingData,
    answers: Answers,
    ipHash: string | null,
    texts: PublicBookingTexts,
  ): Promise<HostOutcome> {
    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(startsAt.getTime() + link.durationMinutes * MINUTE_MS);
    if (await this.availability.liveBusy(link, startsAt)) return "taken";
    const manageToken = randomBytes(MANAGE_TOKEN_BYTES).toString("base64url");
    const reservation = await this.reservations.reserve(
      {
        bookingLinkId: link.id,
        manageToken,
        startsAt,
        endsAt,
        inviteeName: data.name,
        inviteeEmail: data.email,
        timeZone: data.timeZone,
        answers: answers.display,
        ipHash,
        locale: isAppLocale(data.locale) ? data.locale : null,
      },
      () => this.availability.isOpen(link, this.access.now(), startsAt),
    );
    if (!reservation) return "taken";

    const manageUrl = link.inviteeChanges ? bookingManageUrl(this.baseUrl, manageToken) : null;
    const invitation = bookingInvitation(
      link.title,
      data.name,
      data.email,
      manageUrl ? { line: texts.manageLine, url: manageUrl } : null,
    );
    const written = await this.writer.create(link.companyId, host.calendar, {
      title: invitation.title,
      description: invitation.description,
      attendeeEmails: [data.email],
      startsAt,
      endsAt,
      timeZone: link.timeZone,
      videoLink: link.withVideo,
      notifyAttendees: true,
    });
    if (!written.ok) {
      await this.reservations.release(reservation.id);
      return "failed";
    }

    const person = link.personTypeId
      ? await safely("booking-person", () =>
          this.records.findOrCreatePerson({ typeId: link.personTypeId as string, email: data.email, name: data.name }),
        )
      : null;
    const record = link.recordTypeId
      ? await safely("booking-record", () =>
          this.records.createBookingRecord({
            typeId: link.recordTypeId as string,
            title: `${data.name} - ${link.title}`,
            startFieldId: link.startFieldId,
            startsAt,
            timeZone: link.timeZone,
            answers: answers.fields,
            identities: answers.identities,
            person: person ? { ref: person, relationshipId: link.personRelationshipId } : null,
          }),
        )
      : null;
    const refs = [person, record].filter(isRef);
    await safely("booking-links", () => this.links.linkRecords(written.eventId, refs));

    const confirmed = await this.reservations.confirm(reservation.id, {
      calendarEventId: written.eventId,
      personTypeId: person?.typeId ?? null,
      personRecordId: person?.recordId ?? null,
      recordTypeId: record?.typeId ?? null,
      recordId: record?.recordId ?? null,
    });

    const typeId = link.recordTypeId ?? link.personTypeId;
    if (typeId) {
      const payload: FormSubmittedPayload = {
        source: "booking",
        formId: link.id,
        formName: link.title,
        typeId,
        submissionId: reservation.id,
        outcome: "created",
        recordId: record?.recordId ?? null,
        personRecordId: person?.recordId ?? null,
        answers: {
          name: data.name,
          email: data.email,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          timeZone: data.timeZone,
          ...answers.display,
        },
      };
      await safely("booking-form-submitted", () =>
        this.events.publish(
          DomainEvent.FORM_SUBMITTED,
          { entityId: reservation.id, payload },
          { systemCompanyId: link.companyId },
        ),
      );
    }
    await this.announcer.notifyHost(
      {
        id: reservation.id,
        companyId: link.companyId,
        hostUserId: host.userId,
        linkOwnerId: link.userId,
        inviteeName: data.name,
        linkTitle: link.title,
        startsAt,
        linkTimeZone: link.timeZone,
      },
      "booked",
      this.access.memberLocale(),
    );
    if (confirmed) await this.mailer.send({ kind: "confirmed", booking: confirmed });

    return {
      status: "booked",
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      conferenceUrl: written.event.conferenceUrl,
      title: link.title,
      hostName: host.name,
      manageUrl,
      successMessage: link.successMessage,
    };
  }
}
