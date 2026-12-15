"use server";

import type {
  BookingLinkIdData,
  CancelHostedBookingData,
  HostedBookingSlotsQuery,
  RescheduleHostedBookingData,
  SaveBookingLinkData,
} from "@/ee/calendar/booking.schema";

import {
  getCancelHostedBookingInteractor,
  getDeleteBookingLinkInteractor,
  getGetHostedBookingSlotsInteractor,
  getRescheduleHostedBookingInteractor,
  getSaveBookingLinkInteractor,
} from "@/core/di";
import { serializeResult } from "@/core/utils/action-result";

export async function saveBookingLinkAction(input: SaveBookingLinkData) {
  return serializeResult(getSaveBookingLinkInteractor().invoke(input));
}

export async function deleteBookingLinkAction(input: BookingLinkIdData) {
  return serializeResult(getDeleteBookingLinkInteractor().invoke(input));
}

export async function readHostedBookingSlotsAction(input: HostedBookingSlotsQuery) {
  return serializeResult(getGetHostedBookingSlotsInteractor().invoke(input));
}

export async function cancelHostedBookingAction(input: CancelHostedBookingData) {
  return serializeResult(getCancelHostedBookingInteractor().invoke(input));
}

export async function rescheduleHostedBookingAction(input: RescheduleHostedBookingData) {
  return serializeResult(getRescheduleHostedBookingInteractor().invoke(input));
}
