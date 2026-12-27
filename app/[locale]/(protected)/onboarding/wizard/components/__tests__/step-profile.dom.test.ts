import type { RootStore } from "@/core/stores/root.store";
import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ rootStore: null as unknown }));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: vi.fn() }));
vi.mock("@/components/shared/legal-document-links", () => ({ LEGAL_DOCUMENT_LINKS: {} }));
vi.mock("../../actions", () => ({ registerProfileAction: vi.fn() }));

import { reasonsOfInvalidControls } from "@/tests/helpers/invalid-controls";

import { StepProfile } from "../step-profile";
import { StepProfileStore } from "../step-profile.store";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("the profile step", () => {
  it("says on the team sizes themselves that one is missing, until one is picked", async () => {
    const store = new StepProfileStore({} as RootStore);
    harness.rootStore = { stepProfileStore: store, appMode: "cloud" };
    act(() => root.render(createElement(StepProfile, { email: "owner@example.com" })));
    expect(reasonsOfInvalidControls(container)).toEqual([]);

    await act(() => store.onSubmit());
    const sizes = container.querySelector("#onboarding-team-size [role='radiogroup']");
    expect(sizes?.getAttribute("aria-invalid")).toBe("true");
    expect(reasonsOfInvalidControls(container)).toEqual(["OnboardingWizard.profile.teamSize.required"]);

    act(() => store.setTeamSize("small"));
    expect(reasonsOfInvalidControls(container)).toEqual([]);
    expect(sizes?.hasAttribute("aria-describedby")).toBe(false);
  });

  it("keeps the cursor in the field for another source while the profile is saved", () => {
    const store = new StepProfileStore({} as RootStore);
    harness.rootStore = { stepProfileStore: store, appMode: "cloud" };
    act(() => root.render(createElement(StepProfile, { email: "owner@example.com" })));
    act(() => store.setDiscovery("other"));
    act(() => store.setIsLoading(true));

    const field = container.querySelector<HTMLInputElement>("#onboarding-source-detail");
    expect([field?.disabled, field?.readOnly]).toEqual([false, true]);
  });
});
