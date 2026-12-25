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
});
