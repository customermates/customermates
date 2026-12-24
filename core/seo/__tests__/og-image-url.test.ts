import { describe, expect, it } from "vitest";

import { BRAND_NAME } from "@/core/config/brand";
import {
  OG_DESCRIPTION_MAX_LENGTH,
  OG_TITLE_MAX_LENGTH,
  normalizeOgText,
  ogImagePath,
  ogImageText,
} from "@/core/seo/og-image-url";

describe("Open Graph image text", () => {
  it("keeps ordinary page text as it is", () => {
    expect(ogImagePath("Pricing", "Plans and pricing")).toBe(
      "/og/image.png?title=Pricing&description=Plans+and+pricing",
    );
  });

  it("turns line breaks, control and bidirectional characters into single spaces", () => {
    expect(normalizeOgText("  Fake\n\tnews\u202e reversed\u200b   here\u0000 ", 120)).toBe("Fake news reversed here");
  });

  it("keeps a no-break space, so a price does not break from its sign", () => {
    expect(normalizeOgText("Brief  für 49,00\u00a0€", 120)).toBe("Brief für 49,00\u00a0€");
    expect(normalizeOgText("\u00a0 \u202f", 120)).toBeUndefined();
  });

  it("widens a narrow no-break space, which the fonts of the image cannot draw", () => {
    expect(normalizeOgText("12\u202f000\u00a0€", 120)).toBe("12\u00a0000\u00a0€");
  });

  it("drops an invisible character inside a word instead of splitting the word", () => {
    expect(normalizeOgText("Donau\u00adschiff", 120)).toBe("Donauschiff");
  });

  it("cuts text over the limit at a character boundary and marks the cut", () => {
    const title = normalizeOgText("🙂".repeat(200), OG_TITLE_MAX_LENGTH) ?? "";
    expect(Array.from(title)).toHaveLength(OG_TITLE_MAX_LENGTH);
    expect(title.endsWith("🙂…")).toBe(true);
    expect(Array.from(normalizeOgText("x".repeat(5_000), OG_DESCRIPTION_MAX_LENGTH) ?? "")).toHaveLength(
      OG_DESCRIPTION_MAX_LENGTH,
    );
  });

  it("falls back to the brand for an empty title and drops an empty description", () => {
    expect(ogImageText(" \n ", "\u0000")).toEqual({ title: BRAND_NAME });
    expect(ogImagePath("", "")).toBe(`/og/image.png?${new URLSearchParams({ title: BRAND_NAME }).toString()}`);
  });

  it("is stable, so a normalized path normalizes to itself", () => {
    const once = ogImageText(`  ${"Long title ".repeat(30)}`, "Line\nbreak");
    expect(ogImageText(once.title, once.description)).toEqual(once);
  });
});
