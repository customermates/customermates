import { describe, expect, it, vi } from "vitest";

vi.mock("../shortened-paths", () => ({ SHORTENED_PATH_SEGMENTS: new Set(["open", "change"]) }));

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
});

describe("safeErrorPath", () => {
  it.each([
    ["/open/q7Rk", "/open/[redacted]"],
    ["/OPEN/q7Rk", "/OPEN/[redacted]"],
    ["/open/q7Rk/bill", "/open/[redacted]/bill"],
    ["/en/open/change/q7Rk?kind=example", "/en/open/change/[redacted]"],
    ["/open", "/open"],
    ["/guide/q7Rk", "/guide/q7Rk"],
  ])("shortens %s in the path and in a whole address", (path, shown) => {
    expect(safeErrorPath(path)).toBe(shown);
    expect(scrubErrorText(`failed https://app.test${path}`)).toBe(`failed https://app.test${shown}`);
  });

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
