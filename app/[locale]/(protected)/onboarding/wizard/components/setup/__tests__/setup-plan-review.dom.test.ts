import type { Root } from "react-dom/client";
import type { WorkspaceSetupView } from "@/ee/workspace-setup/workspace-setup-status";

import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  rootStore: null as unknown,
  confirm: vi.fn(),
  plan: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string | number>) =>
    values ? `${key} ${Object.values(values).join(" ")}` : key,
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  reportApplicationError: vi.fn(),
}));
vi.mock("../../../workspace-setup-actions", () => ({
  confirmWorkspaceSetupAction: harness.confirm,
  planWorkspaceSetupAction: harness.plan,
  getWorkspaceSetupStatusAction: vi.fn().mockResolvedValue({ ok: false, failure: { kind: "conflict", issues: [] } }),
}));

import { WorkspaceSetupStore } from "../workspace-setup.store";
import { SetupPlanReview, SetupPlanReviewFooter } from "../setup-plan-review";
import { useSetupHeading } from "../use-setup-heading";
import { PLAN_PROGRESS, SETUP_ID, setupPlan, setupView } from "./setup-view-fixture";

let container: HTMLDivElement;
let root: Root;

const user = { source: "user" as const, confidence: 1 };
const ANSWERS: WorkspaceSetupView["interview"]["answers"] = {
  workWith: { ...user, value: { format: "singleChoice", value: "clients" } },
  purpose: { ...user, value: { format: "multipleChoice", values: ["deals", "projects"], custom: [] } },
  mainSteps: { ...user, value: { format: "orderedList", items: [{ label: "A" }, { label: "B" }, { label: "C" }] } },
  pricing: { ...user, value: { format: "singleChoice", value: "timeBased" } },
  existingData: { ...user, value: { format: "singleChoice", value: "empty" } },
};

function view(overrides: Partial<WorkspaceSetupView>) {
  return setupView({ interview: { ...setupView().interview, answers: ANSWERS }, ...overrides });
}

function Heading() {
  const { title, arrivesByItself = false } = useSetupHeading();
  return createElement("h1", { "data-arrives-by-itself": arrivesByItself }, title);
}

function render(setup: WorkspaceSetupView) {
  const store = new WorkspaceSetupStore({ localeStore: { locale: "en" } } as never);
  store.hydrate({ available: true, setup });
  harness.rootStore = {
    workspaceSetupStore: store,
    onboardingWizardStore: { isSubmitting: false, completeSetupStep: vi.fn() },
  };
  act(() =>
    root.render(
      createElement(
        Fragment,
        null,
        createElement(Heading),
        createElement(SetupPlanReview),
        createElement(SetupPlanReviewFooter),
      ),
    ),
  );
  return store;
}

function headingText() {
  return container.querySelector("h1")?.textContent;
}

function headingArrivesByItself() {
  return container.querySelector("h1")?.dataset.arrivesByItself === "true";
}

function rowValue(key: string) {
  return container.querySelector(`#setup-plan-change-${key}`)?.parentElement?.textContent;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  harness.confirm.mockResolvedValue({ ok: true, data: { setupId: SETUP_ID } });
  harness.plan.mockResolvedValue({ ok: true, data: { planRevision: 2 } });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("the heading of a screen that Mate's work brings", () => {
  const followUp = { id: "followUp1" as const, label: "Which?", format: "shortText" as const, maxLength: 80 };
  const asked = { ...setupView().interview, answers: ANSWERS, followUps: "completed" as const };

  it.each([
    ["the plan", { status: "planned" }, "WorkspaceSetup.plan.title"],
    ["the failed plan", { plan: { ...setupView().plan, status: "failed" } }, "WorkspaceSetup.plan.failedTitle"],
    [
      "the follow-up questions",
      { interview: { ...asked, followUpQuestions: [followUp] } },
      "WorkspaceSetup.interview.followUpsTitle",
    ],
  ] satisfies [string, Partial<WorkspaceSetupView>, string][])("says that %s arrives by itself", (_, setup, title) => {
    render(view(setup));

    expect(headingText()).toBe(title);
    expect(headingArrivesByItself()).toBe(true);
  });

  it("does not say so of the draft, which follows a click", () => {
    render(view({ status: "planning" }));

    expect(headingArrivesByItself()).toBe(false);
  });
});

describe("SetupPlanReview", () => {
  it("summarises the answers and the planned lists with a Change link per row", () => {
    render(
      view({
        status: "planned",
        plan: { status: "completed", error: null, revision: 2, plan: setupPlan(), ...PLAN_PROGRESS },
      }),
    );

    expect(headingText()).toBe("WorkspaceSetup.plan.title");
    expect(rowValue("workWith")).toContain("WorkspaceSetup.options.workWith.clients");
    expect(rowValue("lists")).toContain("Contacts, Deals, Tasks, Projects");
    expect(rowValue("pipeline")).toContain("WorkspaceSetup.plan.rows.steps 3");
    expect(rowValue("pricing")).toContain("WorkspaceSetup.options.pricing.timeBased");
    expect(rowValue("start")).toContain("WorkspaceSetup.options.existingData.empty");
    expect(container.querySelector<HTMLButtonElement>("#setup-plan-build")?.disabled).toBe(false);
  });

  it("jumps back to the question behind a row", () => {
    const store = render(
      view({
        status: "planned",
        plan: { status: "completed", error: null, revision: 2, plan: setupPlan(), ...PLAN_PROGRESS },
      }),
    );

    act(() => container.querySelector<HTMLButtonElement>("#setup-plan-change-pricing")?.click());

    expect(store.adjusting).toBe(true);
    expect(store.stage).toBe("interview");
    expect(store.currentQuestion.id).toBe("charge");
  });

  it("builds the confirmed plan revision", async () => {
    render(
      view({
        status: "planned",
        plan: { status: "completed", error: null, revision: 2, plan: setupPlan(), ...PLAN_PROGRESS },
      }),
    );

    await act(() => {
      container.querySelector<HTMLButtonElement>("#setup-plan-build")?.click();
      return Promise.resolve();
    });

    expect(harness.confirm).toHaveBeenCalledWith({ setupId: SETUP_ID, planRevision: 2 });
  });

  it("names the answers but keeps Build and Change disabled while Mate drafts the plan", () => {
    render(view({ status: "planning" }));

    expect(headingText()).toBe("WorkspaceSetup.plan.planningTitle");
    expect(rowValue("lists")).toContain("WorkspaceSetup.options.purpose.deals");
    expect(container.querySelector("#setup-plan-drafting")?.textContent).toMatch(/^WorkspaceSetup\.plan\.progress\./);
    expect(container.querySelector<HTMLButtonElement>("#setup-plan-build")?.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>("#setup-plan-change-workWith")?.disabled).toBe(true);
  });

  it("offers a new attempt when the plan failed", async () => {
    render(view({ plan: { status: "failed", error: "generation", revision: 1, plan: null, ...PLAN_PROGRESS } }));

    expect(headingText()).toBe("WorkspaceSetup.plan.failedTitle");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("WorkspaceSetup.failures.generation");
    await act(() => {
      container.querySelector<HTMLButtonElement>("#setup-plan-retry")?.click();
      return Promise.resolve();
    });

    expect(harness.plan).toHaveBeenCalledWith({ setupId: SETUP_ID });
  });
});
