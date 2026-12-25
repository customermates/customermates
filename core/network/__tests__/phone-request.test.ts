import { describe, expect, it } from "vitest";

import { isPhoneRequest } from "../phone-request";

const SAFARI = "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1";
const CHROME = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0";

describe("isPhoneRequest", () => {
  it.each([
    ["an iPhone", `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${SAFARI} Mobile/15E148 Safari/604.1`, true],
    ["an Android phone", `Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Mobile Safari/537.36`, true],
    ["Firefox on a phone", "Mozilla/5.0 (Android 16; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0", true],
    ["an Android tablet", `Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Safari/537.36`, false],
    ["Firefox on a tablet", "Mozilla/5.0 (Android 16; Tablet; rv:145.0) Gecko/145.0 Firefox/145.0", false],
    ["an iPad that names itself", `Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) ${SAFARI} Mobile/15E148`, false],
    ["a Mac, and an iPad as it is delivered", `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`, false],
    ["a computer with Windows", `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36`, false],
  ])("reads %s from the user agent", (_device, userAgent, phone) => {
    expect(isPhoneRequest(new Headers({ "user-agent": userAgent }))).toBe(phone);
  });

  it("believes the hint of the browser before the user agent", () => {
    expect(isPhoneRequest(new Headers({ "sec-ch-ua-mobile": "?1", "user-agent": "Tablet" }))).toBe(true);
    expect(isPhoneRequest(new Headers({ "sec-ch-ua-mobile": "?0", "user-agent": "Mobile" }))).toBe(false);
  });

  it("takes a request that says nothing for a wide screen", () => {
    expect(isPhoneRequest(new Headers())).toBe(false);
  });
});
