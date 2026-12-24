import { describe, expect, it } from "vitest";

import { isClientTransportError } from "../client-transport-error";

describe("isClientTransportError", () => {
  it.each([
    "Failed to fetch",
    "Load failed",
    "NetworkError when attempting to fetch resource.",
    "network error",
    "Error in input stream",
  ])("recognizes the browser transport TypeError %s", (message) => {
    expect(isClientTransportError(new TypeError(message))).toBe(true);
    expect(isClientTransportError({ name: "TypeError", message })).toBe(true);
  });

  it("recognizes a non-Flight Server Action response", () => {
    expect(isClientTransportError(new Error("An unexpected response was received from the server."))).toBe(true);
  });

  it("does not classify HTTP, application, or same-message non-TypeErrors as transport interruptions", () => {
    expect(isClientTransportError(new Error("Failed to fetch"))).toBe(false);
    expect(isClientTransportError(new TypeError("Cannot read properties of undefined"))).toBe(false);
    expect(isClientTransportError({ name: "Error", message: "Load failed" })).toBe(false);
    expect(isClientTransportError("Failed to fetch")).toBe(false);
    expect(isClientTransportError(null)).toBe(false);
  });
});
