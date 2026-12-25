import type { Root } from "react-dom/client";
import type { UnfinishedSetup } from "@/ee/workspace-setup/unfinished-setup";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  retry: vi.fn(),
  routerRefresh: vi.fn(),
  toastZodErrorTree: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => {
  const router = { refresh: mocks.routerRefresh };
  return { useRouter: () => router };
});
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  reportApplicationError: vi.fn(),
}));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: mocks.toastZodErrorTree }));
vi.mock("@/app/[locale]/(protected)/onboarding/wizard/workspace-setup-actions", () => ({
  retryWorkspaceSetupPhaseAction: mocks.retry,
}));
vi.mock("../actions", () => ({ getUnfinishedSetupAction: mocks.read }));

import { UnfinishedSetupNotice } from "../unfinished-setup-notice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SETUP_ID = "7d0f8a62-55c4-4d55-9a4c-0c2f1d1b9f10";
const failed: UnfinishedSetup = {
  setupId: SETUP_ID,
  building: false,
  failedPhases: [{ key: "dashboard", error: "generation" }],
};
const building: UnfinishedSetup = { setupId: SETUP_ID, building: true, failedPhases: [] };
const answer = (data: UnfinishedSetup | null) => mocks.read.mockResolvedValue({ ok: true, data });

let container: HTMLDivElement;
let root: Root;

const render = (initial: UnfinishedSetup | null) =>
  act(async () => {
    root.render(<UnfinishedSetupNotice initial={initial} />);
    await Promise.resolve();
  });
const notice = () => container.querySelector<HTMLElement>("[data-unfinished-setup]");
const tryAgain = () =>
  act(async () => {
    notice()?.querySelector("button")?.click();
    await vi.advanceTimersByTimeAsync(0);
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("UnfinishedSetupNotice", () => {
  it("names the failed part with its reason, builds it again and shows the page anew once it is there", async () => {
    await render(failed);
    expect(notice()?.textContent).toContain("WorkspaceSetup.build.failedTitle");
    expect(notice()?.textContent).toContain("WorkspaceSetup.build.phases.dashboard");
    expect(notice()?.textContent).toContain("WorkspaceSetup.failures.generation");

    mocks.retry.mockResolvedValue({ ok: true, data: { setupId: SETUP_ID } });
    answer(building);
    await tryAgain();

    expect(mocks.retry).toHaveBeenCalledExactlyOnceWith({ setupId: SETUP_ID, phase: "dashboard" });
    expect(notice()?.dataset.unfinishedSetup).toBe("building");
    expect(document.activeElement).toBe(notice());
    expect(mocks.routerRefresh).not.toHaveBeenCalled();

    answer(null);
    await wait(5_000);
    expect(notice()).toBeNull();
    expect(mocks.routerRefresh).toHaveBeenCalledOnce();
    await wait(20_000);
    expect(mocks.read).toHaveBeenCalledTimes(2);
  });

  it("stays silent while the first build runs and speaks up when a part of it fails", async () => {
    await render(building);
    expect(notice()).toBeNull();

    answer(failed);
    await wait(5_000);

    expect(notice()?.dataset.unfinishedSetup).toBe("failed");
  });

  it("says why a part cannot be built again and keeps offering it", async () => {
    await render(failed);
    mocks.retry.mockResolvedValue({
      ok: false,
      failure: { kind: "validation", issues: [{ code: "custom", path: [], message: "no" }] },
    });
    answer(failed);
    await tryAgain();

    expect(mocks.toastZodErrorTree).toHaveBeenCalledOnce();
    expect(notice()?.dataset.unfinishedSetup).toBe("failed");
    expect(notice()?.querySelector("button")?.disabled).toBe(false);
  });

  it("offers the support where the budget is used up and shows nothing without a setup", async () => {
    await render({ ...failed, failedPhases: [{ key: "knowledgeBase", error: "spendCap" }] });
    expect(notice()?.textContent).toContain("WorkspaceSetup.failures.contactSupport");

    await render(null);
    expect(notice()).toBeNull();
  });
});
