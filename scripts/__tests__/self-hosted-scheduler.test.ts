import { describe, expect, it, vi } from "vitest";

import { callRoute, dueCalls } from "../self-hosted-scheduler.mjs";

describe("self-hosted scheduler", () => {
  it("calls record deliveries on every tick and the lifecycle once per UTC day from 03:00", () => {
    const night = dueCalls(new Date("2027-01-12T02:55:00Z"), "");
    expect(night).toEqual({ paths: ["record-deliveries"], lifecycleDay: "" });

    const first = dueCalls(new Date("2027-01-12T03:00:00Z"), night.lifecycleDay);
    expect(first).toEqual({ paths: ["record-deliveries", "lifecycle"], lifecycleDay: "2027-01-12" });

    const later = dueCalls(new Date("2027-01-12T23:55:00Z"), first.lifecycleDay);
    expect(later).toEqual({ paths: ["record-deliveries"], lifecycleDay: "2027-01-12" });

    expect(dueCalls(new Date("2027-01-13T03:05:00Z"), later.lifecycleDay).paths).toContain("lifecycle");
  });

  it("runs the lifecycle at once when the container starts after 03:00 UTC", () => {
    expect(dueCalls(new Date("2027-01-12T14:00:00Z"), "").paths).toEqual(["record-deliveries", "lifecycle"]);
  });

  it("sends the secret as a bearer token and logs only failures and the lifecycle result", async () => {
    const log = vi.fn();
    const request = vi.fn(async () => new Response("{}", { status: 200 }));
    const options = { baseUrl: "http://127.0.0.1:4000", secret: "synthetic-secret", fetch: request, log };

    await expect(callRoute(options, "record-deliveries")).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith(
      "http://127.0.0.1:4000/api/cron/record-deliveries",
      expect.objectContaining({ headers: { authorization: "Bearer synthetic-secret" } }),
    );
    expect(log).not.toHaveBeenCalled();

    await callRoute(options, "lifecycle");
    expect(log).toHaveBeenLastCalledWith("[scheduler] lifecycle answered 200");
  });

  it("keeps running when a call fails or the app answers an error", async () => {
    const log = vi.fn();
    const failing = vi.fn(async () => {
      throw new Error("connect ECONNREFUSED");
    });
    await expect(
      callRoute({ baseUrl: "http://127.0.0.1:4000", secret: "s", fetch: failing, log }, "record-deliveries"),
    ).resolves.toBe(false);
    expect(log).toHaveBeenLastCalledWith("[scheduler] record-deliveries failed: connect ECONNREFUSED");

    const refusing = vi.fn(async () => new Response("Unauthorized", { status: 401 }));
    await expect(
      callRoute({ baseUrl: "http://127.0.0.1:4000", secret: "s", fetch: refusing, log }, "record-deliveries"),
    ).resolves.toBe(false);
    expect(log).toHaveBeenLastCalledWith("[scheduler] record-deliveries answered 401");
  });
});
