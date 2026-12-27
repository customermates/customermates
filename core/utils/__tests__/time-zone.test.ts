import { describe, expect, it } from "vitest";

import {
  currentTimeZoneName,
  sameTimeZone,
  timeZoneLabel,
  timeZoneMatches,
  timeZoneNames,
  timeZoneOptions,
  timeZonePlace,
} from "../time-zone";

describe("the list of time zones", () => {
  it("holds UTC and a saved zone the browser does not list, and nothing for a zone that is not chosen", () => {
    expect(timeZoneNames("Etc/GMT+5")).toContainEqual({ value: "Etc/GMT+5", label: "Etc/GMT+5" });
    expect(timeZoneNames("")[0]).toEqual({ value: "UTC", label: "UTC" });
    expect(timeZoneNames("").every((zone) => zone.value && zone.label)).toBe(true);
  });

  it("maps legacy zone names to their current names and leaves current names alone", () => {
    expect(currentTimeZoneName("Asia/Calcutta")).toBe("Asia/Kolkata");
    expect(currentTimeZoneName("Europe/Kiev")).toBe("Europe/Kyiv");
    expect(currentTimeZoneName("Europe/Berlin")).toBe("Europe/Berlin");
  });

  it("labels a zone with its current name and spaces instead of underscores", () => {
    expect(timeZoneLabel("America/New_York")).toBe("America/New York");
    expect(timeZoneLabel("Asia/Saigon")).toBe("Asia/Ho Chi Minh");
  });

  it("names the place and its offset on that day, and knows a zone under its former name", () => {
    expect(timeZonePlace("America/New_York", "en", new Date("2027-01-15T12:00:00.000Z"))).toBe("New York (GMT-5)");
    expect(timeZonePlace("America/New_York", "en", new Date("2027-07-15T12:00:00.000Z"))).toBe("New York (GMT-4)");
    expect(timeZonePlace("UTC", "en", new Date("2027-01-15T12:00:00.000Z"))).toBe("UTC");
    expect(sameTimeZone("Asia/Calcutta", "Asia/Kolkata")).toBe(true);
    expect(sameTimeZone("Europe/Berlin", "America/New_York")).toBe(false);
  });

  it("matches every search word anywhere in the value, ignoring case and underscores", () => {
    expect(timeZoneMatches("America/New York GMT-5 America/New_York", "new york")).toBe(1);
    expect(timeZoneMatches("America/New York GMT-5 America/New_York", "YORK gmt")).toBe(1);
    expect(timeZoneMatches("Asia/Kolkata GMT+5:30 Asia/Kolkata", "kolk")).toBe(1);
    expect(timeZoneMatches("Asia/Kolkata GMT+5:30 Asia/Kolkata", "berlin")).toBe(0);
  });

  it("offers each zone once under its current name with its offset, UTC first", () => {
    const at = new Date("2027-01-15T12:00:00.000Z");
    const options = timeZoneOptions("en", "Asia/Calcutta", at);
    const values = options.map((option) => option.value);

    expect(values[0]).toBe("UTC");
    expect(values).toContain("Asia/Kolkata");
    expect(values).not.toContain("Asia/Calcutta");
    expect(new Set(values).size).toBe(values.length);
    expect(options.find((option) => option.value === "Asia/Kolkata")).toEqual({
      value: "Asia/Kolkata",
      label: "Asia/Kolkata",
      offset: "GMT+5:30",
    });
  });
});
