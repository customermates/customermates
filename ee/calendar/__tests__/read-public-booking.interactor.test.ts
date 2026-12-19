import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import { MOCK_ZOD_MODULE, MOCK_PRISMA_DB_MODULE, createMockDiModule } from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();
const mockEnv = vi.hoisted(() => ({
  NODE_ENV: "test",
  APP_MODE: "cloud" as string,
  BASE_URL: "http://localhost:4000",
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  BETTER_AUTH_SECRET: "0".repeat(32),
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);

import { renderTokenAgeMs, renderTokenIssuedTo } from "@/core/network/public-submit-guard";

import type { BookingLinkLookup } from "../booking-link.repo";

import { ReadPublicBookingInteractor } from "../read-public-booking.interactor";
import {
  type AccessOptions,
  ANA,
  BO,
  buildAccess,
  calendarId,
  calendarRow,
  candidate,
  LINK_ID,
  lookupLink,
  OWNER,
  TOKEN,
} from "./public-booking-fixtures";

const SECRET = "booking-read-secret";
const NOW = new Date("2026-11-16T10:00:00.000Z");

function build(options: { link?: BookingLinkLookup; calendars?: AccessOptions["calendars"] } = {}) {
  const { access, lookup } = buildAccess({
    link: options.link ?? lookupLink({ hostName: "Ben", companyId: mockUser.companyId, userId: mockUser.id }),
    calendars: options.calendars,
    authSecret: SECRET,
    now: NOW,
  });
  return { interactor: new ReadPublicBookingInteractor(access, { loadModel: vi.fn() }), lookup };
}

const TEAM = lookupLink({
  hostName: "Ben",
  assignment: "roundRobin",
  hostCandidates: [candidate(OWNER), candidate(ANA), candidate(BO)],
});

beforeEach(() => {
  vi.clearAllMocks();
  mockEnv.APP_MODE = "cloud";
});

describe("ReadPublicBookingInteractor", () => {
  it("returns the page with a render token that proves when the page was rendered", async () => {
    const result = await build().interactor.invoke({ token: TOKEN, visitor: "v" });

    if (result.status !== "available") throw new Error("expected an available page");
    expect(result.page).toMatchObject({
      title: "Intro call",
      identity: { primary: "Test User", secondary: "Acme", image: { kind: "initials", name: "Test User" } },
      showDuration: true,
      video: null,
      durationMinutes: 30,
      horizonEndsAt: "2026-12-16T10:00:00.000Z",
    });
    expect(renderTokenAgeMs(result.page.renderToken, LINK_ID, new Date(NOW.getTime() + 5_000), SECRET)).toBe(5_000);
    expect(renderTokenAgeMs(result.page.renderToken, "other-link", new Date(NOW.getTime() + 5_000), SECRET)).toBeNull();
    expect(renderTokenIssuedTo(result.page.renderToken, "v", SECRET)).toBe(true);
    expect(renderTokenIssuedTo(result.page.renderToken, "w", SECRET)).toBe(false);
  });

  it("carries the workspace's logo and accent colour, and no brand when none is set", async () => {
    const plain = await build().interactor.invoke({ token: TOKEN });
    const branded = await build({
      link: lookupLink({
        companyId: mockUser.companyId,
        userId: mockUser.id,
        brand: { accentColor: "#0f62fe", logoKey: "logo_key_abcdefghijkl" },
      }),
    }).interactor.invoke({ token: TOKEN });

    expect(plain).toMatchObject({ status: "available", page: { brand: null } });
    expect(branded).toMatchObject({
      status: "available",
      page: { brand: { accentColor: "#0f62fe", logoUrl: "/api/brand/logo/logo_key_abcdefghijkl" } },
    });
  });

  it("is unavailable outside the cloud and does not look the link up", async () => {
    mockEnv.APP_MODE = "self-hosted";
    const { interactor, lookup } = build();

    expect(await interactor.invoke({ token: TOKEN })).toEqual({ status: "unavailable" });
    expect(lookup.findByTokenUnscoped).not.toHaveBeenCalled();
  });

  it("shows a round robin page with more than one usable host under the workspace name", async () => {
    const result = await build({ link: TEAM }).interactor.invoke({ token: TOKEN });

    expect(result).toMatchObject({
      status: "available",
      page: { identity: { primary: "Acme", secondary: null, image: { kind: "initials", name: "Acme" } } },
    });
  });

  it("names the one host left when the other hosts cannot take bookings", async () => {
    const result = await build({
      link: TEAM,
      calendars: { [calendarId(OWNER.id)]: null, [calendarId(ANA.id)]: calendarRow(ANA.id), [calendarId(BO.id)]: null },
    }).interactor.invoke({ token: TOKEN });

    expect(result).toMatchObject({
      status: "available",
      page: { identity: { primary: "Ana Host", secondary: "Acme" } },
    });
  });

  it("shows the name, image, colour and details the page's appearance settings choose", async () => {
    const page = async (overrides: Partial<BookingLinkLookup>) => {
      const result = await build({
        link: lookupLink({ companyId: mockUser.companyId, userId: mockUser.id, ...overrides }),
      }).interactor.invoke({ token: TOKEN });
      if (result.status !== "available") throw new Error("expected an available page");
      return result.page;
    };

    expect((await page({ nameShown: "custom", customName: "Customermates" })).identity.primary).toBe("Customermates");
    expect((await page({ nameShown: "workspace" })).identity).toMatchObject({ primary: "Acme", secondary: null });
    expect((await page({ nameShown: "host" })).identity).toMatchObject({ primary: "Test User", secondary: null });
    expect((await page({ nameShown: "none", imageShown: "none" })).identity).toEqual({
      primary: null,
      secondary: null,
      image: null,
    });
    expect(
      (
        await page({
          imageShown: "hostPhoto",
          hostCandidates: [{ ...candidate(OWNER), avatarUrl: "https://lh3.example.com/photo.png" }],
        })
      ).identity.image,
    ).toEqual({ kind: "image", url: "https://lh3.example.com/photo.png", shape: "photo", alt: "Test User" });
    expect(
      (await page({ imageShown: "hostPhoto", hostCandidates: [{ ...candidate(OWNER), avatarUrl: "javascript:x" }] }))
        .identity.image,
    ).toEqual({ kind: "initials", name: "Test User" });
    expect((await page({ imageShown: "uploaded", imageKey: "key_abcdefghijklmnopqr" })).identity.image).toMatchObject({
      url: "/api/booking/image/key_abcdefghijklmnopqr",
    });
    expect((await page({ accentColor: "#1d4ed8", brand: { accentColor: "#0f62fe", logoKey: null } })).brand).toEqual({
      accentColor: "#1d4ed8",
      logoUrl: null,
    });
    expect(await page({ withVideo: true })).toMatchObject({ video: "google" });
    expect(await page({ withVideo: true, showVideo: false })).toMatchObject({ video: null });
    expect(await page({ showDuration: false })).toMatchObject({ showDuration: false });
  });

  it("ends the visitor's calendar at Bookable until, and counts the horizon from Bookable from", async () => {
    const page = async (overrides: Partial<BookingLinkLookup>) => {
      const result = await build({
        link: lookupLink({ companyId: mockUser.companyId, userId: mockUser.id, ...overrides }),
      }).interactor.invoke({ token: TOKEN });
      if (result.status !== "available") throw new Error("expected an available page");
      return result.page.horizonEndsAt;
    };

    expect(await page({ bookableUntil: "2026-11-30" })).toBe("2026-11-30T22:59:59.999Z");
    expect(await page({ bookableFrom: "2027-01-13" })).toBe("2027-02-11T23:00:00.000Z");
  });

  it("is unavailable for a malformed token", async () => {
    expect(await build().interactor.invoke({ token: "x" })).toEqual({ status: "unavailable" });
  });
});
