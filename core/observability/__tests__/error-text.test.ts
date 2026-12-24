import { describe, expect, it, vi } from "vitest";

vi.mock("../shortened-paths", () => ({
  SHORTENED_PATHS: ["open", "open/change", "api/letters"],
  PATHS_BEFORE_A_NAME: ["w"],
}));

import { safeErrorPath, safeIdentifier, scrubErrorText } from "../error-text";

describe("scrubErrorText", () => {
  it("keeps the final text bounded when redaction expands short values", () => {
    const message = scrubErrorText("a@b.co ".repeat(400), 2000);
    expect(message.length).toBeLessThanOrEqual(2000);
    expect(message).not.toContain("a@b.co");
  });

  it("removes addresses of people, passwords and tokens", () => {
    expect(scrubErrorText("sent to person@example.com with password=secret and Bearer abc.def")).toBe(
      "sent to [redacted email] with password=[redacted] and Bearer [redacted]",
    );
  });

  it.each([
    ["app.test/open/q7Rk", "app.test/open/[redacted]"],
    ["//app.test/open/q7Rk?kind=example", "//app.test/open/[redacted]"],
    ["localhost:3000/open/q7Rk?kind=example", "localhost:3000/open/[redacted]"],
    ["/sign-in?callbackURL=/open/q7Rk", "/sign-in"],
    ["/sign-in?callbackURL=%2Fopen%2Fq7Rk", "/sign-in"],
    ["/guide/too%20much?page=2#open", "/guide/too%20much"],
  ])("keeps of %s what is left of a whole address too", (address, shown) => {
    expect(scrubErrorText(`Failed to load ${address} (404)`)).toBe(`Failed to load ${shown} (404)`);
  });

  it.each([
    "at /app/.next/server/open.js:12 with 3/4 parts, /guide/too%20much and and/or? Yes: a ? b : c",
    "/var/task/.next/server/app/[locale]/(public)/open/[token]/page.js",
    "/_next/static/chunks/app/%5Blocale%5D/(public)/open/%5Btoken%5D/page-1a2b.js",
    "at /app/.next/server/app/open/page.js:3:12 and https://app.test/_next/static/chunks/open/parts/view-1a2b.js",
    "Cannot find module '@/open/use-mobile' imported from './open/close' and features/open/view",
    "Invalid regular expression: /^a?b$/",
    "Users/2024#5",
  ])("leaves %s as it is", (text) => {
    expect(scrubErrorText(text)).toBe(text);
  });
});

describe("the part of an address that only its reader may know", () => {
  it.each([
    ["/open/q7Rk", "/open/[redacted]"],
    ["/OPEN/q7Rk", "/OPEN/[redacted]"],
    ["/open/q7Rk/bill", "/open/[redacted]/bill"],
    ["/en/open/change/q7Rk?kind=example", "/en/open/change/[redacted]"],
    ["/api/letters/q7Rk", "/api/letters/[redacted]"],
    ["/en/w/open/open/q7Rk", "/en/w/open/open/[redacted]"],
  ])("is taken out of %s", (address, shown) => {
    expect(safeErrorPath(address)).toBe(shown);
    expect(scrubErrorText(`failed https://app.test${address}`)).toBe(`failed https://app.test${shown}`);
    expect(scrubErrorText(`Failed to load ${address} (404)`)).toBe(`Failed to load ${shown} (404)`);
    expect(scrubErrorText(`href="${address}"`)).toBe(`href="${shown}"`);
  });

  it.each(["/open", "/open/change", "/guide/open", "/letters/spring", "/en/w/open/records/contacts"])(
    "is not looked for in %s",
    (address) => {
      expect(safeErrorPath(address)).toBe(address);
      expect(scrubErrorText(`Failed to load ${address} (404)`)).toBe(`Failed to load ${address} (404)`);
    },
  );
});

describe("safeErrorPath", () => {
  it("has no path for something that is none", () => {
    expect(safeErrorPath(undefined)).toBeUndefined();
    expect(safeErrorPath("https://")).toBeUndefined();
  });
});

describe("safeIdentifier", () => {
  it("accepts opaque ids only", () => {
    expect(safeIdentifier("user_1-a")).toBe("user_1-a");
    expect(safeIdentifier("person@example.com")).toBeUndefined();
    expect(safeIdentifier("a".repeat(129))).toBeUndefined();
    expect(safeIdentifier(12)).toBeUndefined();
  });
});
