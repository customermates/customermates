import { randomUUID } from "node:crypto";

import type { Client } from "pg";

type Owner = { companyId: string; userId: string };

const WORKING_DAY = [{ start: "09:00", end: "17:00" }];

export const EVERY_DAY_WORKING_HOURS = Object.fromEntries(
  ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => [day, WORKING_DAY]),
);

export function e2eToken(): string {
  return `e2e${randomUUID().replace(/-/gu, "")}`;
}

export async function addCalendar(database: Client, owner: Owner, accountId: string, name = "Work"): Promise<string> {
  const calendarId = randomUUID();
  await database.query(
    'INSERT INTO "Calendar"(id,"companyId","connectedAccountId","unipileCalendarId",name,"updatedAt") VALUES($1,$2,$3,$4,$5,now())',
    [calendarId, owner.companyId, accountId, `e2e_local_${calendarId}`, name],
  );
  return calendarId;
}

export async function connectCalendarAccount(database: Client, owner: Owner, email = "owner@synthetic.test") {
  const accountId = randomUUID();
  await database.query(
    'INSERT INTO "ConnectedAccount"(id,"companyId","userId","unipileAccountId",provider,status,"hasMessaging","hasCalendar","emailAddress","displayName","updatedAt") VALUES($1,$2,$3,$4,\'google\',\'ok\',true,true,$5,$5,now())',
    [accountId, owner.companyId, owner.userId, `e2e_local_${accountId}`, email],
  );
  return { accountId, calendarId: await addCalendar(database, owner, accountId) };
}

export type BookingPageSeed = {
  title?: string;
  description?: string | null;
  assignment?: "single" | "roundRobin";
  minNoticeMinutes?: number;
  horizonDays?: number;
  workingHours?: Record<string, unknown>;
  withVideo?: boolean;
};

export async function addBookingPage(database: Client, owner: Owner, calendarId: string, seed: BookingPageSeed = {}) {
  const id = randomUUID();
  const token = e2eToken();
  await database.query(
    'INSERT INTO "BookingLink"(id,"companyId","userId","calendarId",token,title,description,"durationMinutes","minNoticeMinutes","horizonDays","timeZone","workingHours","withVideo",assignment,"updatedAt") VALUES($1,$2,$3,$4,$5,$6,$7,30,$8,$9,\'UTC\',$10,$11,$12::"BookingAssignment",now())',
    [
      id,
      owner.companyId,
      owner.userId,
      calendarId,
      token,
      seed.title ?? "Intro call",
      seed.description ?? null,
      seed.minNoticeMinutes ?? 0,
      seed.horizonDays ?? 30,
      JSON.stringify(seed.workingHours ?? EVERY_DAY_WORKING_HOURS),
      seed.withVideo ?? false,
      seed.assignment ?? "single",
    ],
  );
  return { id, token };
}

export async function addBooking(
  database: Client,
  owner: Owner,
  bookingLinkId: string,
  booking: { startsAt: Date; inviteeName: string; inviteeEmail: string; hostUserId?: string },
): Promise<string> {
  const manageToken = e2eToken();
  await database.query(
    'INSERT INTO "Booking"(id,"companyId","bookingLinkId","hostUserId","manageToken",status,"inviteeName","inviteeEmail","startsAt","endsAt","timeZone","updatedAt") VALUES($1,$2,$3,$4,$5,\'confirmed\',$6,$7,$8,$9,\'UTC\',now())',
    [
      randomUUID(),
      owner.companyId,
      bookingLinkId,
      booking.hostUserId ?? owner.userId,
      manageToken,
      booking.inviteeName,
      booking.inviteeEmail,
      booking.startsAt,
      new Date(booking.startsAt.getTime() + 30 * 60_000),
    ],
  );
  return manageToken;
}
