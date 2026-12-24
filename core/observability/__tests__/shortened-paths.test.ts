import { describe, expect, it } from "vitest";

import { errorFrames } from "../error-report";
import { safeErrorPath, scrubErrorText } from "../error-text";

describe("our addresses in an error report", () => {
  it.each([
    ["/en/invitation/q7Rk", "/en/invitation/[redacted]"],
    ["/de/book/q7Rk", "/de/book/[redacted]"],
    ["/de/book/manage/q7Rk", "/de/book/manage/[redacted]"],
    ["/f/q7Rk", "/f/[redacted]"],
    ["/en/p/q7Rk", "/en/p/[redacted]"],
    ["/api/hooks/q7Rk", "/api/hooks/[redacted]"],
    ["/api/calendar/subscriptions/q7Rk", "/api/calendar/subscriptions/[redacted]"],
    ["/api/auth/reset-password/q7Rk?callbackURL=%2Fen", "/api/auth/reset-password/[redacted]"],
    ["/en/auth/reset-password?token=q7Rk", "/en/auth/reset-password"],
    ["/w/acme/records/contacts", "/w/acme/records/contacts"],
    ["/en/w/book/records/contacts", "/en/w/book/records/contacts"],
  ])("shortens %s", (path, shown) => {
    expect(safeErrorPath(path)).toBe(shown);
    expect(scrubErrorText(`failed at https://app.test${path}`)).toBe(`failed at https://app.test${shown}`);
  });

  it("leaves the folder names in the address of a script alone", () => {
    const script = "https://app.test/_next/static/chunks/app/[locale]/(public)/f/[token]/page-1a2b.js";
    expect(errorFrames(`Error: failed\n    at run (${script}:1:9)`)[0].file).toContain("/f/[token]/page-1a2b.js");
  });
});
