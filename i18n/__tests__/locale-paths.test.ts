import { beforeEach, describe, expect, it, vi } from "vitest";

async function localePaths(prefix: "always" | "as-needed") {
  vi.doMock("../locale-registry", () => ({
    DEFAULT_LOCALE: "sv",
    LOCALE_PREFIX: prefix,
    ROUTING_LOCALES: ["sv", "da"],
  }));
  return await import("../locale-paths");
}

beforeEach(() => {
  vi.resetModules();
});

describe("paths with a locale", () => {
  it("puts every locale in front when the site always shows it", async () => {
    const { buildLocalePath } = await localePaths("always");

    expect(buildLocalePath("sv", "/")).toBe("/sv");
    expect(buildLocalePath("sv", "/pricing")).toBe("/sv/pricing");
    expect(buildLocalePath("da", "/pricing")).toBe("/da/pricing");
  });

  it("leaves the default locale out when the site shows only the others", async () => {
    const { buildLocalePath } = await localePaths("as-needed");

    expect(buildLocalePath("sv", "/")).toBe("/");
    expect(buildLocalePath("sv", "/pricing")).toBe("/pricing");
    expect(buildLocalePath("da", "/")).toBe("/da");
    expect(buildLocalePath("da", "/pricing")).toBe("/da/pricing");
  });

  it("names the address with its locale whatever the site shows", async () => {
    const { prefixedLocalePath } = await localePaths("as-needed");

    expect(prefixedLocalePath("sv", "/")).toBe("/sv");
    expect(prefixedLocalePath("sv", "/pricing")).toBe("/sv/pricing");
  });

  it("finds the locale of an address in any case and takes it off again", async () => {
    const { routingLocaleFromPathname, routingLocaleFromUrlSegment, stripLocalePrefix } = await localePaths("always");

    expect(routingLocaleFromUrlSegment("DA")).toBe("da");
    expect(routingLocaleFromUrlSegment("da-DK")).toBeNull();
    expect(routingLocaleFromPathname("/Sv/pricing")).toBe("sv");
    expect(routingLocaleFromPathname("/dansk/pricing")).toBeNull();
    expect(routingLocaleFromPathname("/")).toBeNull();
    expect(stripLocalePrefix("/da/pricing")).toBe("/pricing");
    expect(stripLocalePrefix("/DA")).toBe("/");
    expect(stripLocalePrefix("/pricing")).toBe("/pricing");
  });
});
