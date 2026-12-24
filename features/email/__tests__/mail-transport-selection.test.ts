import { createElement } from "react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({
  APP_MODE: "self-hosted",
  BASE_URL: "http://localhost:4000",
  AUTH_ALLOWED_HOSTS: ["localhost:4000"],
  NODE_ENV: "production" as "development" | "production" | "test",
  RESEND_API_KEY: undefined as string | undefined,
  RESEND_OPERATOR_EMAIL: "",
}));

vi.mock("@/env", () => ({ env: mockEnv }));

const { getEmailService, getMailTransport } = await import("@/core/di");

describe("the mail transport of the container", () => {
  beforeEach(() => {
    mockEnv.NODE_ENV = "production";
    mockEnv.RESEND_API_KEY = undefined;
  });

  it("sends through Resend on a production server with a key", () => {
    mockEnv.RESEND_API_KEY = "test-key";

    expect(getMailTransport()?.kind).toBe("resend");
    expect(getEmailService().isConfigured()).toBe(true);
  });

  it.each([undefined, ""])("has none on a production server with the key %j", (key) => {
    mockEnv.RESEND_API_KEY = key;

    expect(getMailTransport()).toBeNull();
    expect(getEmailService().isConfigured()).toBe(false);
  });

  it.each(["development", "test"] as const)(
    "never sends in %s, even with a key, and writes the mail to the log",
    async (mode) => {
      mockEnv.NODE_ENV = mode;
      mockEnv.RESEND_API_KEY = "test-key";
      const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
      const react = createElement("a", { href: "https://example.com/sign-in" }) as ReactElement<
        Record<string, unknown>
      >;

      expect(getMailTransport()?.kind).toBe("log");
      await expect(getEmailService().send({ to: "max@example.com", subject: "Sign in", react })).resolves.toBe(true);
      expect(consoleLog).toHaveBeenCalledExactlyOnceWith("[EmailService] EMAIL (local only)", {
        from: "Customermates <>",
        to: "max@example.com",
        subject: "Sign in",
        props: { href: "https://example.com/sign-in" },
      });
      consoleLog.mockRestore();
    },
  );
});
