import { describe, expect, it } from "vitest";

import { parseCaptureHomepageArgs } from "../capture-homepage-options";
import { parseCaptureSolutionStageArgs } from "../capture-solution-stage-options";
import {
  DEFAULT_CAPTURE_BASE_URL,
  captureNavigationUrl,
  isLoopbackBaseUrl,
  parseCaptureSolutionsArgs,
} from "../capture-solutions-options";

describe("capture-solutions options", () => {
  it("defaults to capturing from the local demo instance", () => {
    expect(parseCaptureSolutionsArgs([])).toEqual({
      allowDirty: false,
      allowPlaceholders: false,
      baseUrl: DEFAULT_CAPTURE_BASE_URL,
      locales: [],
      mode: "capture",
      navOnly: false,
      only: [],
      resetDatabase: false,
      revision: "",
      workers: 1,
    });
  });

  it("takes several captures at once in a copy that is told its commit", () => {
    const args = ["--revision", "62036520a", "--workers", "5"];
    const expected = { revision: "62036520a", workers: 5 };

    expect(parseCaptureHomepageArgs(args)).toMatchObject(expected);
    expect(parseCaptureSolutionsArgs(args)).toMatchObject(expected);
    expect(parseCaptureSolutionStageArgs(args)).toMatchObject(expected);
    expect(() => parseCaptureSolutionsArgs(["--workers", "0"])).toThrow("above zero");
    expect(() => parseCaptureSolutionStageArgs(["--workers", "two"])).toThrow("above zero");
  });

  it("parses check, placeholder and capture flags", () => {
    expect(parseCaptureSolutionsArgs(["--check", "--allow-placeholders"])).toMatchObject({
      allowPlaceholders: true,
      mode: "check",
    });
    expect(parseCaptureSolutionsArgs(["--placeholders"]).mode).toBe("placeholders");
    expect(
      parseCaptureSolutionsArgs(["--base-url", "http://localhost:4600/", "--only", "smb,agencies", "--reset-db"]),
    ).toMatchObject({ baseUrl: "http://localhost:4600", only: ["smb", "agencies"], resetDatabase: true });
    expect(parseCaptureSolutionsArgs(["--nav-only"]).navOnly).toBe(true);
  });

  it.each([
    ["homepage", parseCaptureHomepageArgs],
    ["solutions", parseCaptureSolutionsArgs],
    ["solution stage", parseCaptureSolutionStageArgs],
  ])("refuses remote hosts, unknown flags and missing values (%s)", (_, parse) => {
    expect(isLoopbackBaseUrl("https://demo.customermates.com")).toBe(false);
    expect(isLoopbackBaseUrl("http://127.0.0.1:3000")).toBe(true);
    expect(() => parse(["--base-url", "https://demo.customermates.com"])).toThrow("local demo");
    expect(() => parse(["--nope"])).toThrow("Unknown argument");
    expect(() => parse(["--only"])).toThrow("needs a value");
    expect(() => parse(["--locales", ""])).toThrow("needs a value");
  });

  it("closes the assistant in the captured URL", () => {
    expect(captureNavigationUrl("http://127.0.0.1:3000", "/en/w/small-business/dashboard")).toBe(
      "http://127.0.0.1:3000/en/w/small-business/dashboard?agentChat=closed",
    );
    expect(captureNavigationUrl("http://127.0.0.1:3000", "/en/w/whatsapp/inbox?threadId=t1")).toBe(
      "http://127.0.0.1:3000/en/w/whatsapp/inbox?threadId=t1&agentChat=closed",
    );
  });
});
