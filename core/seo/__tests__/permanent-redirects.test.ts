import { beforeEach, describe, expect, it, vi } from "vitest";

const LOCALES = ["sv", "da"];

async function redirectsWith(prefix: "always" | "as-needed") {
  vi.doMock("../../../i18n/locale-registry", () => ({
    DEFAULT_LOCALE: "sv",
    LOCALE_PREFIX: prefix,
    ROUTING_LOCALES: LOCALES,
  }));
  const { permanentAliasRedirects } = await import("../permanent-redirects");
  return permanentAliasRedirects({ "/old": "/new", "/gone": "/" }, LOCALES);
}

beforeEach(() => {
  vi.resetModules();
});

describe("redirects of retired pages", () => {
  it("leads every locale to its own page and the bare address to the default locale", async () => {
    expect(await redirectsWith("always")).toEqual([
      { source: "/sv/old", destination: "/sv/new", permanent: true },
      { source: "/da/old", destination: "/da/new", permanent: true },
      { source: "/old", destination: "/sv/new", permanent: true },
      { source: "/sv/gone", destination: "/sv", permanent: true },
      { source: "/da/gone", destination: "/da", permanent: true },
      { source: "/gone", destination: "/sv", permanent: true },
    ]);
  });

  it("does not add the default locale where the site leaves it out, but still answers its address", async () => {
    expect((await redirectsWith("as-needed")).slice(0, 3)).toEqual([
      { source: "/sv/old", destination: "/new", permanent: true },
      { source: "/da/old", destination: "/da/new", permanent: true },
      { source: "/old", destination: "/new", permanent: true },
    ]);
  });
});
