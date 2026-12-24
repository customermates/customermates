import { describe, expect, it } from "vitest";

import { redactAnalyticsUrl } from "../analytics-redaction";

describe("redactAnalyticsUrl", () => {
  it("replaces an access token in the path and drops query and fragment", () => {
    const token = "a".repeat(64);
    expect(redactAnalyticsUrl(`https://example.com/en/book/manage/${token}?x=1#top`)).toBe(
      "https://example.com/en/book/manage/token",
    );
    expect(redactAnalyticsUrl("https://example.com/en/contact?topic=CbhL3c5RJUputU_DjTW9GhQP")).toBe(
      "https://example.com/en/contact",
    );
  });

  it("replaces tokens with mixed characters", () => {
    expect(redactAnalyticsUrl("https://example.com/en/p/Ab3dEfGh1jKlMnOpQrStUv9x")).toBe(
      "https://example.com/en/p/token",
    );
  });

  it("keeps ordinary pages as they are", () => {
    expect(redactAnalyticsUrl("https://example.com/")).toBe("https://example.com/");
    expect(redactAnalyticsUrl("https://example.com/en/blog/how-to-move-from-a-spreadsheet-to-a-crm")).toBe(
      "https://example.com/en/blog/how-to-move-from-a-spreadsheet-to-a-crm",
    );
  });

  it("still strips the query when the value is no full address", () => {
    expect(redactAnalyticsUrl("/en/contact?topic=abc")).toBe("/en/contact");
  });

  it("keeps only the parameters it is asked to keep", () => {
    const source = (search: string): [string, string][] => {
      const value = new URLSearchParams(search).get("utm_source");
      return value ? [["utm_source", value]] : [];
    };

    expect(redactAnalyticsUrl("https://example.com/en?utm_source=news&click=Cj0Test#top", source)).toBe(
      "https://example.com/en?utm_source=news",
    );
    expect(redactAnalyticsUrl("https://example.com/en?click=Cj0Test", source)).toBe("https://example.com/en");
  });
});
