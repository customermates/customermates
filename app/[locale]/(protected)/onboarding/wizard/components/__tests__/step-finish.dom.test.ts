import type { Root } from "react-dom/client";
import type { WorkspaceSetupPhaseStatus } from "@/ee/workspace-setup/workspace-setup.schema";
import type { WorkspaceSetupView } from "@/ee/workspace-setup/workspace-setup-status";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ rootStore: null as unknown }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  reportApplicationError: vi.fn(),
}));

import { StepFinish } from "../step-finish";
import { phaseView, setupView } from "../setup/__tests__/setup-view-fixture";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function building(start: string, dataModel: WorkspaceSetupPhaseStatus) {
  const { interview } = setupView();
  return setupView({
    status: "building",
    interview: {
      ...interview,
      answers: { existingData: { source: "user", confidence: 1, value: { format: "singleChoice", value: start } } },
    },
    phases: [phaseView("dataModel", dataModel), phaseView("views", "completed"), phaseView("dashboard", "running")],
  });
}

async function finishWith(complete: () => Promise<void>, setup: WorkspaceSetupView | null) {
  harness.rootStore = {
    onboardingWizardStore: { complete, isSubmitting: false },
    workspaceSetupStore: { setup },
  };
  await act(async () => {
    root.render(createElement(StepFinish, { key: setup?.phases[0].status }));
    await Promise.resolve();
  });
}

describe("StepFinish", () => {
  it("completes the onboarding on its own and offers a manual retry", async () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    await finishWith(complete, null);

    expect(complete).toHaveBeenCalledTimes(1);
    act(() => container.querySelector<HTMLButtonElement>("button")?.click());
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it("waits with an own list until the lists are there, and lets the owner go on at once", async () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    await finishWith(complete, building("ownList", "running"));
    expect(complete).not.toHaveBeenCalled();

    act(() => container.querySelector<HTMLButtonElement>("button")?.click());
    expect(complete).toHaveBeenCalledTimes(1);

    await finishWith(complete, building("ownList", "completed"));
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it("does not wait for the build with example records", async () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    await finishWith(complete, building("sampleData", "running"));

    expect(complete).toHaveBeenCalledTimes(1);
  });
});
