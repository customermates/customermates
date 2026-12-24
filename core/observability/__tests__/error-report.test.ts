import { afterEach, describe, expect, it, vi } from "vitest";

import { errorFrames, errorReport, safeErrorPath, scrubErrorText } from "../error-report";
import { errorReportingEnabled } from "@/core/errors/reporting-provider";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("native error normalization", () => {
  it("omits unknown browser line numbers while retaining valid zero columns", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_BUILD_ID", "build-1");
    const report = errorReport(new Error("unavailable coordinates"), "browser", {
      frames: [{ file: "https://app.test/script.js", line: 0, column: 0 }],
    });
    expect(JSON.parse(JSON.stringify(report)).frames).toEqual([{ file: "https://app.test/script.js", column: 0 }]);
    expect(errorFrames("Error\n at run (https://app.test/script.js:0:0)")).toEqual([
      { file: "https://app.test/script.js", function: "run", line: undefined, column: 0 },
    ]);
  });

  it("keeps the final text bounded when redaction expands short values", () => {
    const message = scrubErrorText("a@b.co ".repeat(400), 2000);
    expect(message.length).toBeLessThanOrEqual(2000);
    expect(message).not.toContain("a@b.co");
  });

  it("reduces prisma invocation errors to model, operation and argument names", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_BUILD_ID", "build-1");
    const prismaMessage = [
      "",
      "Invalid `prisma.messagingThread.upsert()` invocation:",
      "",
      "{",
      '  create: { name: "Synthetic Contact", lastMessagePreview: "synthetic preview", lastMessageAt: new Date("Invalid Date") }',
      "}",
      "",
      "Invalid value for argument `lastMessageAt`: Provided Date object is invalid. Expected Date.",
    ].join("\n");
    const report = errorReport(
      Object.assign(new Error(prismaMessage), { name: "PrismaClientValidationError" }),
      "server",
    );

    expect(report?.message).toBe("Invalid prisma.messagingThread.upsert() invocation: arguments lastMessageAt");
    expect(JSON.stringify(report)).not.toContain("Synthetic Contact");
    expect(JSON.stringify(report)).not.toContain("synthetic preview");
  });

  it("reports from an HTTP browser where randomUUID is unavailable", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_BUILD_ID", "build-1");
    vi.stubGlobal("crypto", { getRandomValues: (bytes: Uint8Array) => bytes.fill(1) });
    expect(errorReport(new Error("fixture"), "browser")?.id).toBe("01".repeat(16));
  });
  it("defaults to native reporting and rejects invalid configuration", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "");
    expect(errorReportingEnabled()).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "off");
    expect(errorReportingEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "vercle");
    expect(errorReportingEnabled).toThrow("off or vercel");
  });

  it("keeps compiled V8 and Firefox coordinates without query strings or credentials", () => {
    const frames = errorFrames(
      "Error: failed\n    at throwHere (https://person:password@app.test/_next/chunk.js?token=private:1:9)\ncaller@https://app.test/_next/other.js:3:12",
    );
    expect(frames).toEqual([
      { file: "https://app.test/_next/other.js", function: "caller", line: 3, column: 12 },
      { file: "https://app.test/_next/chunk.js", function: "throwHere", line: 1, column: 9 },
    ]);
  });

  it("includes bounded context and causes without arbitrary extras or browser identity", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_BUILD_ID", "build-1");
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_RELEASE", "a".repeat(40));
    const cause = new Error("failed password=secret person@example.com");
    const error = new Error("failed https://app.test/en/invitation/private?token=secret", { cause });
    cause.stack = "Error: failed password=secret person@example.com\n at fail (/app/.next/server/cause.js:2:4)";
    error.stack = "Error: wrapped failure\n at wrapper (/app/.next/server/outer.js:3:4)";
    const context = {
      user: { id: "user-1" },
      tags: { companyId: "company-1", kind: "cleanup-failure" },
      contexts: { workflow: { workflowName: "synthetic" } },
      path: "/en/invitation/private?token=secret",
      extra: { password: "secret" },
    };
    const report = errorReport(error, "server", context);
    expect(report).toMatchObject({
      buildId: "build-1",
      release: "a".repeat(40),
      path: "/en/invitation/[redacted]",
      tenant: { userId: "user-1", companyId: "company-1" },
      workflowName: "synthetic",
      tags: { kind: "cleanup-failure" },
    });
    expect(report?.causes).toHaveLength(1);
    expect(JSON.stringify(report)).not.toMatch(/private|secret|person@example/);
    expect(errorReport(error, "browser", context)?.tenant).toBeUndefined();
  });

  it.each([
    ["/en/invitation/q7Rk", "/en/invitation/[redacted]"],
    ["/de/book/q7Rk", "/de/book/[redacted]"],
    ["/de/book/manage/q7Rk", "/de/book/manage/[redacted]"],
    ["/f/q7Rk", "/f/[redacted]"],
    ["/en/p/q7Rk", "/en/p/[redacted]"],
    ["/api/hooks/q7Rk", "/api/hooks/[redacted]"],
    ["/api/calendar/subscriptions/q7Rk", "/api/calendar/subscriptions/[redacted]"],
    ["/api/auth/reset-password/q7Rk?callbackURL=%2Fen", "/api/auth/reset-password/[redacted]"],
    ["/en/auth/reset-password?token=q7Rk", "/en/auth/reset-password"],
    ["/w/acme/records/contacts", "/w/acme/records/contacts"],
    ["/en/w/book/records/contacts", "/en/w/book/records/contacts"],
  ])("shortens %s", (path, shown) => {
    expect(safeErrorPath(path)).toBe(shown);
    expect(scrubErrorText(`failed at https://app.test${path}`)).toBe(`failed at https://app.test${shown}`);
  });

  it("leaves the folder names in the address of a script alone", () => {
    const script = "https://app.test/_next/static/chunks/app/[locale]/(public)/f/[token]/page-1a2b.js";
    expect(errorFrames(`Error: failed\n    at run (${script}:1:9)`)[0].file).toContain("/f/[token]/page-1a2b.js");
  });

  it("bounds cyclic causes", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_BUILD_ID", "build-1");
    const error = new Error("failed");
    error.cause = error;
    expect(errorReport(error, "server")?.causes).toBeUndefined();
  });
});
