import { describe, expect, it } from "vitest";

import {
  type BookingIdentitySource,
  DEFAULT_BOOKING_APPEARANCE,
  bookingBrand,
  bookingIdentity,
  bookingIdentityLabel,
  safeImageUrl,
} from "../booking-appearance";

const SOURCE: BookingIdentitySource = {
  ...DEFAULT_BOOKING_APPEARANCE,
  hostName: "Benjamin Wagner",
  hostAvatarUrl: "https://lh3.googleusercontent.com/a/photo=s96-c",
  workspaceName: "Mission Control",
  brand: { accentColor: "#0f62fe", logoKey: "logo_key_abcdefghijkl" },
  team: false,
};

const identity = (overrides: Partial<BookingIdentitySource>) => bookingIdentity({ ...SOURCE, ...overrides });

describe("booking page identity", () => {
  it("shows host and workspace with the workspace logo by default, as pages looked before", () => {
    expect(identity({})).toEqual({
      primary: "Benjamin Wagner",
      secondary: "Mission Control",
      image: { kind: "image", url: "/api/brand/logo/logo_key_abcdefghijkl", shape: "logo", alt: "Mission Control" },
    });
    expect(identity({ brand: null }).image).toEqual({ kind: "initials", name: "Benjamin Wagner" });
  });

  it("shows exactly the chosen name", () => {
    expect(identity({ nameShown: "host" })).toMatchObject({ primary: "Benjamin Wagner", secondary: null });
    expect(identity({ nameShown: "workspace" })).toMatchObject({ primary: "Mission Control", secondary: null });
    expect(identity({ nameShown: "custom", customName: "Customermates" })).toMatchObject({
      primary: "Customermates",
      secondary: null,
    });
    expect(identity({ nameShown: "none" })).toMatchObject({ primary: null, secondary: null });
  });

  it("falls back sensibly when a name is missing", () => {
    expect(identity({ nameShown: "custom", customName: "  " }).primary).toBe("Mission Control");
    expect(identity({ nameShown: "workspace", workspaceName: null }).primary).toBe("Benjamin Wagner");
    expect(identity({ workspaceName: "Benjamin Wagner" })).toMatchObject({
      primary: "Benjamin Wagner",
      secondary: null,
    });
  });

  it("names the workspace on a round robin page whose host is not chosen yet", () => {
    expect(identity({ team: true })).toMatchObject({ primary: "Mission Control", secondary: null });
    expect(identity({ team: true, nameShown: "host" }).primary).toBe("Mission Control");
    expect(identity({ team: true, imageShown: "hostPhoto" }).image).toMatchObject({ shape: "logo" });
  });

  it("shows the chosen image and initials when it is missing", () => {
    expect(identity({ imageShown: "hostPhoto" }).image).toEqual({
      kind: "image",
      url: "https://lh3.googleusercontent.com/a/photo=s96-c",
      shape: "photo",
      alt: "Benjamin Wagner",
    });
    expect(identity({ imageShown: "hostPhoto", hostAvatarUrl: null }).image).toEqual({
      kind: "initials",
      name: "Benjamin Wagner",
    });
    expect(identity({ imageShown: "uploaded", imageKey: "key_abcdefghijklmnopqr" }).image).toMatchObject({
      url: "/api/booking/image/key_abcdefghijklmnopqr",
    });
    expect(identity({ imageShown: "uploaded" }).image).toMatchObject({ kind: "initials" });
    expect(identity({ imageShown: "initials", nameShown: "workspace" }).image).toEqual({
      kind: "initials",
      name: "Mission Control",
    });
    expect(identity({ imageShown: "none" }).image).toBeNull();
  });

  it("strips control characters from names", () => {
    expect(identity({ nameShown: "custom", customName: "Acme\u0007 GmbH" }).primary).toBe("Acme GmbH");
  });

  it("shows only https or own photo addresses", () => {
    expect(safeImageUrl("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(safeImageUrl("/api/avatar/1")).toBe("/api/avatar/1");
    expect(safeImageUrl("//evil.example/a.png")).toBeNull();
    expect(safeImageUrl("http://example.com/a.png")).toBeNull();
    expect(safeImageUrl("javascript:alert(1)")).toBeNull();
    expect(safeImageUrl('https://example.com/a.png" onerror="x')).toBeNull();
  });

  it("puts the shown names on one line and falls back when the page shows none", () => {
    expect(bookingIdentityLabel(identity({}), "Fallback")).toBe("Benjamin Wagner · Mission Control");
    expect(bookingIdentityLabel(identity({ nameShown: "none" }), "Fallback")).toBe("Fallback");
  });

  it("lets the page's own colour win over the workspace colour", () => {
    const brand = { accentColor: "#0f62fe", logoKey: null };

    expect(bookingBrand({ ...DEFAULT_BOOKING_APPEARANCE, accentColor: "#1d4ed8" }, brand)).toEqual({
      accentColor: "#1d4ed8",
      logoUrl: null,
    });
    expect(bookingBrand(DEFAULT_BOOKING_APPEARANCE, brand)).toEqual({ accentColor: "#0f62fe", logoUrl: null });
    expect(bookingBrand(DEFAULT_BOOKING_APPEARANCE, null)).toBeNull();
    expect(bookingBrand({ ...DEFAULT_BOOKING_APPEARANCE, accentColor: "red" }, null)).toBeNull();
  });
});
