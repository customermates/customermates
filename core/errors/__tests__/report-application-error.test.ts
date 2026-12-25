import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ captureError: vi.fn() }));

vi.mock("../client-reporter", () => ({ captureError: harness.captureError }));

const DIGEST = "CUSTOMERMATES_WORKSPACE_CHANGED";
const ISSUE = { code: "custom", path: [], message: "", customCode: "workspaceChanged" };

async function freshModule() {
  vi.resetModules();
  const errors = { ...(await import("../report-application-error")), ...(await import("../workspace-changed-notice")) };
  const showDialog = vi.fn();
  const toast = vi.fn();
  errors.registerWorkspaceChangedHandler(showDialog);
  errors.registerApplicationErrorHandler(toast);
  return { errors, showDialog, toast };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("notifyIfWorkspaceChanged", () => {
  it.each([
    ["a serialized action result", { ok: false, code: "workspaceChanged", error: { errors: [], digest: DIGEST } }],
    ["a typed action result", { ok: false, failure: { kind: "conflict", issues: [ISSUE] } }],
    ["a typed failure", { kind: "conflict", issues: [ISSUE] }],
    ["a REST failure body", { error: { kind: "conflict", issues: [ISSUE] } }],
    ["a redacted server action error", Object.assign(new Error("redacted"), { digest: DIGEST })],
  ])("opens the reload dialog for %s", async (_shape, failure) => {
    const { errors, showDialog } = await freshModule();

    expect(errors.notifyIfWorkspaceChanged(failure)).toBe(true);
    expect(showDialog).toHaveBeenCalledOnce();
    expect(errors.hasWorkspaceChanged()).toBe(true);
  });

  it.each([
    ["a successful result", { ok: true, data: 3 }],
    ["another refusal", { ok: false, code: "permissionDenied", error: { errors: ["Forbidden"] } }],
    ["another typed refusal", { ok: false, failure: { kind: "authorization", issues: [] } }],
    ["a plain error", new Error("offline")],
    ["nothing", null],
  ])("leaves %s to its caller", async (_shape, value) => {
    const { errors, showDialog } = await freshModule();

    expect(errors.notifyIfWorkspaceChanged(value)).toBe(false);
    expect(showDialog).not.toHaveBeenCalled();
    expect(errors.hasWorkspaceChanged()).toBe(false);
  });
});

describe("reportApplicationError", () => {
  it("reports an unexpected error while the tab is current", async () => {
    const { errors, toast } = await freshModule();
    const error = new Error("boom");

    errors.reportApplicationError(error);

    expect(harness.captureError).toHaveBeenCalledExactlyOnceWith(error);
    expect(toast).toHaveBeenCalledExactlyOnceWith(error);
  });

  it("reports nothing and shows no toast once the tab's workspace changed", async () => {
    const { errors, showDialog, toast } = await freshModule();

    errors.reportApplicationError(Object.assign(new Error("redacted"), { digest: DIGEST }));
    errors.reportApplicationError(new Error("Inbox unread count could not be loaded"));

    expect(showDialog).toHaveBeenCalledOnce();
    expect(harness.captureError).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("captureApplicationError", () => {
  it("captures an unexpected error and never shows a toast", async () => {
    const { errors, showDialog, toast } = await freshModule();
    const error = new Error("boom");

    errors.captureApplicationError(error);

    expect(harness.captureError).toHaveBeenCalledExactlyOnceWith(error);
    expect(toast).not.toHaveBeenCalled();
    expect(showDialog).not.toHaveBeenCalled();
  });

  it.each([
    ["a typed workspace-changed result", { ok: false, failure: { kind: "conflict", issues: [ISSUE] } }],
    ["a redacted workspace-changed error", Object.assign(new Error("redacted"), { digest: DIGEST })],
  ])("captures nothing and opens no dialog for %s", async (_shape, failure) => {
    const { errors, showDialog, toast } = await freshModule();

    errors.captureApplicationError(failure);

    expect(harness.captureError).not.toHaveBeenCalled();
    expect(showDialog).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(errors.hasWorkspaceChanged()).toBe(false);
  });

  it("captures nothing once the tab's workspace changed", async () => {
    const { errors, toast } = await freshModule();

    errors.notifyWorkspaceChanged();
    errors.captureApplicationError(new Error("late failure"));

    expect(harness.captureError).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it.each([
    { name: "captures nothing in the demo, whatever its address is", appMode: "demo", host: "example.com", times: 0 },
    {
      name: "captures an error on a server of one's own that has demo in its address",
      appMode: "self-hosted",
      host: "demo.example.com",
      times: 1,
    },
  ])("$name", async ({ appMode, host, times }) => {
    const { errors, toast } = await freshModule();
    vi.stubGlobal("window", { location: { hostname: host } });
    vi.stubGlobal("document", { documentElement: { dataset: { appMode } } });

    errors.captureApplicationError(new Error("boom"));

    vi.unstubAllGlobals();
    expect(harness.captureError).toHaveBeenCalledTimes(times);
    expect(toast).not.toHaveBeenCalled();
  });
});
