import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { publicPageHomeHref } from "../public-page-home-href";

describe("the home button of an unavailable public form or link", () => {
  it("leads to the Customermates site on the hosted product", () => {
    expect(publicPageHomeHref("cloud")).toBe("https://customermates.com");
    expect(publicPageHomeHref("demo")).toBe("https://customermates.com");
  });

  it("is left out on a self-hosted instance, whose visitors are not the vendor's", () => {
    expect(publicPageHomeHref("self-hosted")).toBeUndefined();
  });

  it.each(["app/[locale]/(public)/f/[token]/public-form-unavailable.tsx", "app/[locale]/(public)/p/[token]/public-link-frame.tsx"])(
    "is the target %s uses, with no fixed host of its own",
    (file) => {
      const source = readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
      expect(source).toContain("backHref={publicPageHomeHref(appMode)}");
      expect(source).not.toContain("https://customermates.com");
    },
  );
});
