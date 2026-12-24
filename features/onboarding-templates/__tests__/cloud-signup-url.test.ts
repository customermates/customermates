import { describe, expect, it } from "vitest";

import { CLOUD_ORIGIN } from "@/core/config/brand";
import { signupRequestFromRequest } from "@/features/acquisition/signup-source";

import { cloudMateSignupUrl } from "../cloud-signup-url";

describe("the sign-up address of the demo", () => {
  it("names the demo as the last page, which the sign-up cannot learn from another host", () => {
    const url = new URL(cloudMateSignupUrl("de"));

    expect(url.origin + url.pathname).toBe("https://customermates.com/de/auth/signup");
    expect(
      signupRequestFromRequest({
        searchParams: Object.fromEntries(url.searchParams),
        referer: "https://demo.customermates.com/",
        baseUrl: CLOUD_ORIGIN,
      }),
    ).toMatchObject({ job: "workspace", lastPage: "/demo" });
  });
});
