import { describe, expect, it } from "vitest";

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
    expect(normalizeOgText("  Fake\n\tnews‮ reversed​   here\u0000 ", 120)).toBe("Fake news reversed here");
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
    expect(ogImageText(" \n ", "\u0000")).toEqual({ title: "Customermates" });
    expect(ogImagePath("", "")).toBe("/og/image.png?title=Customermates");
  });

  it("is stable, so a normalized path normalizes to itself", () => {
    const once = ogImageText(`  ${"Long title ".repeat(30)}`, "Line\nbreak");
    expect(ogImageText(once.title, once.description)).toEqual(once);
  });
});
