import type { Validated } from "@/core/validation/validation.utils";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import { randomBytes } from "node:crypto";

import { ConnectedAccountStatus, Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { fail, failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { fileSizeLabel } from "@/core/utils/format-bytes";
import { BRAND_LOGO_MAX_BYTES, sniffBrandLogoType } from "@/features/workspace-brand/brand-image";
import { resolveUserLocale } from "@/i18n/user-locale";

import type { BrandLogoWrite } from "@/features/workspace-brand/workspace-brand.repo";

import type { BookingHostWrite, BookingLinkRepo, BookingLinkWrite } from "./booking-link.repo";
import type { CalendarWriteAccessRepo } from "./calendar-write-access.repo";
import type { MeetingRecordService } from "./meeting-record.service";

import {
  type BookingLinkDto,
  type SaveBookingLinkData,
  BOOKING_LINK_LIMIT_PER_USER,
  BookingLinkSchema,
  SaveBookingLinkSchema,
} from "./booking.schema";
import { DEFAULT_BOOKING_APPEARANCE } from "./booking-appearance";
import { storedQuestions, toBookingLinkDtos } from "./booking-link-dto";
import { invalidBookingList } from "./booking-link-validation";
import { DEFAULT_WORKING_HOURS } from "./working-hours";

const TOKEN_BYTES = 18;

@TenantInteractor({ resource: Resource.inboxMessages, manage: "upsert" })
export class SaveBookingLinkInteractor extends AuthenticatedInteractor<SaveBookingLinkData, BookingLinkDto> {
  constructor(
    private repo: BookingLinkRepo,
    private access: CalendarWriteAccessRepo,
    private records: MeetingRecordService,
    private entitlements: EntitlementService,
    private baseUrl: string,
  ) {
    super();
  }

  @Write({ input: SaveBookingLinkSchema, output: BookingLinkSchema })
  async invoke(data: SaveBookingLinkData): Validated<BookingLinkDto> {
    const denied = await this.entitlements.require("messaging");
    if (denied) return denied;

    const { id, hostUserIds, image, ...changes } = data;
    const current = id ? await this.repo.find(id) : null;
    if (id && !current) return failNotFound(CustomErrorCode.bookingLinkNotFound, ["id"]);
    if (!current && (await this.repo.countOwn()) >= BOOKING_LINK_LIMIT_PER_USER)
      return fail(CustomErrorCode.bookingLinkLimitReached, [], { limit: BOOKING_LINK_LIMIT_PER_USER });

    const merged = {
      calendarId: changes.calendarId ?? current?.calendarId ?? null,
      title: changes.title ?? current?.title ?? "",
      description: changes.description !== undefined ? changes.description : (current?.description ?? null),
      durationMinutes: changes.durationMinutes ?? current?.durationMinutes ?? 30,
      bufferMinutes: changes.bufferMinutes ?? current?.bufferMinutes ?? 0,
      minNoticeMinutes: changes.minNoticeMinutes ?? current?.minNoticeMinutes ?? 240,
      horizonDays: changes.horizonDays ?? current?.horizonDays ?? 30,
      timeZone: changes.timeZone ?? current?.timeZone ?? "UTC",
      workingHours: changes.workingHours ?? current?.workingHours ?? DEFAULT_WORKING_HOURS,
      withVideo: changes.withVideo ?? current?.withVideo ?? false,
      personTypeId: changes.personTypeId !== undefined ? changes.personTypeId : (current?.personTypeId ?? null),
      personRelationshipId:
        changes.personRelationshipId !== undefined
          ? changes.personRelationshipId
          : (current?.personRelationshipId ?? null),
      recordTypeId: changes.recordTypeId !== undefined ? changes.recordTypeId : (current?.recordTypeId ?? null),
      startFieldId: changes.startFieldId !== undefined ? changes.startFieldId : (current?.startFieldId ?? null),
      questions: changes.questions ?? (current ? storedQuestions(current.questions) : []),
      successMessage: changes.successMessage !== undefined ? changes.successMessage : (current?.successMessage ?? null),
      enabled: changes.enabled ?? current?.enabled ?? true,
      assignment: changes.assignment ?? current?.assignment ?? "single",
      inviteeChanges: changes.inviteeChanges ?? current?.inviteeChanges ?? true,
      nameShown: changes.nameShown ?? current?.nameShown ?? DEFAULT_BOOKING_APPEARANCE.nameShown,
      customName: changes.customName !== undefined ? changes.customName : (current?.customName ?? null),
      imageShown: changes.imageShown ?? current?.imageShown ?? DEFAULT_BOOKING_APPEARANCE.imageShown,
      showDuration: changes.showDuration ?? current?.showDuration ?? true,
      showVideo: changes.showVideo ?? current?.showVideo ?? true,
      accentColor: changes.accentColor !== undefined ? changes.accentColor : (current?.accentColor ?? null),
      bookableFrom: changes.bookableFrom !== undefined ? changes.bookableFrom : (current?.bookableFrom ?? null),
      bookableUntil: changes.bookableUntil !== undefined ? changes.bookableUntil : (current?.bookableUntil ?? null),
      blockedDates: [...new Set(changes.blockedDates ?? current?.blockedDates ?? [])].sort(),
      excludedCalendarIds: [...new Set(changes.excludedCalendarIds ?? current?.excludedCalendarIds ?? [])],
    } satisfies BookingLinkWrite;

    if (merged.nameShown === "custom" && !merged.customName)
      return fail(CustomErrorCode.bookingCustomNameRequired, ["customName"]);
    if (merged.bookableFrom && merged.bookableUntil && merged.bookableFrom > merged.bookableUntil)
      return fail(CustomErrorCode.bookingDatesInvalid, ["bookableUntil"]);

    let imageWrite: BrandLogoWrite | null | undefined = image === null ? null : undefined;
    if (typeof image === "string") {
      const bytes = new Uint8Array(Buffer.from(image, "base64"));
      if (bytes.length > BRAND_LOGO_MAX_BYTES) {
        return fail(CustomErrorCode.recordFileTooLarge, ["image"], {
          limit: fileSizeLabel(BRAND_LOGO_MAX_BYTES, resolveUserLocale(this.user)),
        });
      }
      const type = sniffBrandLogoType(bytes);
      if (!type) return fail(CustomErrorCode.bookingImageInvalid, ["image"]);
      imageWrite = { bytes, type, key: randomBytes(24).toString("base64url") };
    }
    const hasImage = imageWrite === undefined ? Boolean(current?.imageKey) : imageWrite !== null;
    if (merged.imageShown === "uploaded" && !hasImage) return fail(CustomErrorCode.bookingImageRequired, ["image"]);

    let hosts: BookingHostWrite[] | undefined;
    if (hostUserIds !== undefined) {
      const wanted =
        merged.assignment === "roundRobin" ? [...new Set(hostUserIds)].filter((userId) => userId !== this.user.id) : [];
      if (wanted.length && !this.user.role?.isSystemRole)
        return fail(CustomErrorCode.bookingHostsNotAllowed, ["hostUserIds"]);
      const members = wanted.length ? await this.access.listMemberCalendars() : [];
      hosts = [];
      for (const userId of wanted) {
        const member = members.find((item) => item.userId === userId);
        if (!member) return fail(CustomErrorCode.bookingHostWithoutCalendar, ["hostUserIds"]);
        hosts.push({ userId, calendarId: member.calendarId });
      }
    }

    if (!current || changes.calendarId) {
      const calendar = merged.calendarId ? await this.access.findOwnCalendar(merged.calendarId) : null;
      if (!calendar) return failNotFound(CustomErrorCode.calendarNotFound, ["calendarId"]);
      if (calendar.accountStatus !== ConnectedAccountStatus.ok)
        return fail(CustomErrorCode.calendarNeedsReconnect, ["calendarId"]);
    }

    const listsChanged =
      !current ||
      ["personTypeId", "personRelationshipId", "recordTypeId", "startFieldId", "questions"].some(
        (key) => key in changes,
      );
    if (listsChanged && (merged.personTypeId || merged.recordTypeId || merged.questions.length)) {
      const model = await this.records.loadModel();
      const invalid = model ? invalidBookingList(model, merged) : ["recordTypeId"];
      if (invalid) return fail(CustomErrorCode.bookingListInvalid, invalid);
    }

    if (merged.excludedCalendarIds.length) {
      const furtherHosts =
        merged.assignment === "roundRobin" ? (hosts ?? current?.hosts ?? []).map((host) => host.userId) : [];
      const hosted = new Set(
        (await this.access.listHostCalendars([this.user.id, ...furtherHosts])).map((calendar) => calendar.id),
      );
      const unknown = (changes.excludedCalendarIds ?? []).findIndex((calendarId) => !hosted.has(calendarId));
      if (unknown >= 0) return fail(CustomErrorCode.bookingCalendarNotHosted, ["excludedCalendarIds", unknown]);
      merged.excludedCalendarIds = merged.excludedCalendarIds.filter((calendarId) => hosted.has(calendarId));
    }

    const write = { ...merged, ...(imageWrite === undefined ? {} : { image: imageWrite }) };
    const row = current
      ? await this.repo.update(current.id, write, hosts)
      : await this.repo.create(randomBytes(TOKEN_BYTES).toString("base64url"), write, hosts ?? []);
    if (!row) return failNotFound(CustomErrorCode.bookingLinkNotFound, ["id"]);
    const [saved] = await toBookingLinkDtos([row], this.baseUrl, this.access);

    return { ok: true as const, data: saved.dto };
  }
}
