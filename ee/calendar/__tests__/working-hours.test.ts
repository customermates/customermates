import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("de"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

import { getZodParseContext } from "@/core/validation/zod-error-map-server";

import { DEFAULT_WORKING_HOURS, WorkingHoursSchema } from "../working-hours";

describe("what is said about a time that cannot be saved", () => {
  it.each([
    [{ start: "17:00", end: "09:00" }, "end", "Common.errors.bookingHoursInvalid"],
    [{ start: "09:00", end: "09:00" }, "end", "Common.errors.bookingHoursInvalid"],
    [{ start: "", end: "17:00" }, "start", "Common.errors.mustNotBeBlank"],
    [{ start: "09:00", end: "" }, "end", "Common.errors.mustNotBeBlank"],
    [{ start: "9:00", end: "17:00" }, "start", "Use 24-hour HH:MM, for example 09:30"],
  ])("names the time and what is wrong with it: %j", async (window, time, message) => {
    const parsed = WorkingHoursSchema.safeParse(
      { ...DEFAULT_WORKING_HOURS, monday: [window] },
      await getZodParseContext(),
    );

    expect(parsed.error?.issues).toEqual([expect.objectContaining({ path: ["monday", 0, time], message })]);
  });

  it("names the day whose hours overlap", async () => {
    const monday = [
      { start: "09:00", end: "13:00" },
      { start: "12:00", end: "17:00" },
    ];
    const parsed = WorkingHoursSchema.safeParse({ ...DEFAULT_WORKING_HOURS, monday }, await getZodParseContext());

    expect(parsed.error?.issues).toEqual([
      expect.objectContaining({ path: ["monday"], message: "Common.errors.bookingHoursOverlap" }),
    ]);
  });
});
