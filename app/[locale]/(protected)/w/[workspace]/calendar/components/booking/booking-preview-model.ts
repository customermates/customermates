import type { BookingVideoShown, PublicBookingPage } from "@/ee/calendar/booking.schema";
import type { BookingSetup } from "@/ee/calendar/booking-setup";
import type { BookingLinkForm } from "../../../settings/(account)/components/booking-link-modal.store";

import { bookingIdentity } from "@/ee/calendar/booking-appearance";
import { computeFreeSlots, freeSlotWindow, type FreeSlot, type FreeSlotRules } from "@/ee/calendar/free-slots";

const BOOKING_PREVIEW_DAYS = 14;
const DAY_MS = 86_400_000;
const PREVIEW_SLOT_LIMIT = 200;
const UNSAVED_IMAGE_KEY = "unsaved_image_preview_key";

export type BookingPreviewContext = {
  hostName: string;
  hostAvatarUrl: string | null;
  workspaceName: string | null;
  fallbackTitle: string;
  now: Date;
};

export function bookingPreviewRules(form: BookingLinkForm): FreeSlotRules {
  return {
    workingHours: form.workingHours,
    timeZone: form.timeZone,
    durationMinutes: form.durationMinutes,
    bufferMinutes: form.bufferMinutes,
    minNoticeMinutes: form.minNoticeMinutes,
    horizonDays: form.horizonDays,
    stepMinutes: Math.min(30, form.durationMinutes),
    bookableFrom: form.bookableFrom || null,
    bookableUntil: form.bookableUntil || null,
    blockedDates: form.blockedDates,
  };
}

function previewHorizonEnd(form: BookingLinkForm, now: Date): string {
  try {
    return freeSlotWindow(bookingPreviewRules(form), now).latest.toISOString();
  } catch {
    return new Date(now.getTime() + form.horizonDays * DAY_MS).toISOString();
  }
}

function previewVideo(form: BookingLinkForm, setup: BookingSetup): BookingVideoShown {
  if (!form.withVideo || !form.showVideo) return null;
  const provider = setup.calendars.find((calendar) => calendar.id === form.calendarId)?.provider;

  return provider === "google" || provider === "outlook" ? provider : "video";
}

export function bookingPreviewPage(
  form: BookingLinkForm,
  setup: BookingSetup,
  context: BookingPreviewContext,
): PublicBookingPage {
  const list = setup.lists.find((item) => item.id === form.recordTypeId);
  const questions = form.recordTypeId
    ? form.questions.flatMap((entry) => {
        const field = list?.questionFields.find((item) => item.id === entry.fieldId);
        if (!field?.question) return [];
        return [
          {
            ...field.question,
            label: entry.label ?? field.label,
            required: entry.required || field.question.required,
          },
        ];
      })
    : [];
  const logoKey = setup.brand?.logoUrl?.split("/").pop() ?? null;
  const identity = bookingIdentity({
    nameShown: form.nameShown,
    customName: form.customName.trim() || null,
    imageShown: form.imageShown,
    imageKey: form.imagePreviewUrl ? UNSAVED_IMAGE_KEY : null,
    accentColor: null,
    hostName: context.hostName,
    hostAvatarUrl: context.hostAvatarUrl,
    workspaceName: context.workspaceName,
    brand: logoKey ? { accentColor: null, logoKey } : null,
    team: form.assignment === "roundRobin" && form.hostUserIds.length > 0,
  });
  const image =
    identity.image?.kind === "image" && identity.image.url.endsWith(UNSAVED_IMAGE_KEY) && form.imagePreviewUrl
      ? { ...identity.image, url: form.imagePreviewUrl }
      : identity.image;
  const accentColor = form.accentColor || setup.brand?.accentColor || null;
  const brand = accentColor || setup.brand?.logoUrl ? { accentColor, logoUrl: setup.brand?.logoUrl ?? null } : null;
  const horizonEndsAt = previewHorizonEnd(form, context.now);

  return {
    title: form.title.trim() || context.fallbackTitle,
    description: form.description.trim() || null,
    durationMinutes: form.durationMinutes,
    horizonDays: form.horizonDays,
    horizonEndsAt,
    timeZone: form.timeZone,
    identity: { ...identity, image },
    showDuration: form.showDuration,
    video: previewVideo(form, setup),
    questions,
    renderToken: "",
    brand,
  };
}

export function bookingPreviewSlots(form: BookingLinkForm, now: Date): FreeSlot[] {
  if (!form.timeZone) return [];
  try {
    const rules = bookingPreviewRules(form);
    const window = freeSlotWindow(rules, now);
    const from = window.earliest > now ? window.earliest : now;

    return computeFreeSlots({
      rules,
      now,
      busy: [],
      to: new Date(from.getTime() + BOOKING_PREVIEW_DAYS * DAY_MS),
      limit: PREVIEW_SLOT_LIMIT,
    });
  } catch {
    return [];
  }
}
