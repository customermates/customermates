import type { Root } from "react-dom/client";

import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  rootStore: null as unknown,
  back: vi.fn(),
  save: vi.fn(),
  plan: vi.fn(),
  recordQuestion: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock("next-intl", () => {
  const t = (key: string, values?: Record<string, string | number>) =>
    values ? `${key} ${Object.values(values).join(" ")}` : key;
  t.raw = (key: string) => (key.startsWith("WorkspaceSetup.suggestedSteps.") ? ["Inquiry", "Proposal", "Won"] : key);
  return { useTranslations: () => t };
});
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  captureApplicationError: harness.captureError,
}));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));
vi.mock("../../../workspace-setup-actions", () => ({
  recordWorkspaceSetupQuestionAction: harness.recordQuestion,
  saveWorkspaceSetupAnswersAction: harness.save,
  planWorkspaceSetupAction: harness.plan,
  getWorkspaceSetupStatusAction: vi.fn().mockResolvedValue({ ok: false, failure: { kind: "conflict", issues: [] } }),
}));

import { reasonsOfInvalidControls } from "@/tests/helpers/invalid-controls";

import { WorkspaceSetupStore } from "../workspace-setup.store";
import { SetupQuestions, SetupQuestionsFooter } from "../setup-questions";
import { PLAN_PROGRESS, SETUP_ID, setupPlan, setupView } from "./setup-view-fixture";

let container: HTMLDivElement;
let root: Root;
let store: WorkspaceSetupStore;

function render() {
  act(() =>
    root.render(createElement(Fragment, null, createElement(SetupQuestions), createElement(SetupQuestionsFooter))),
  );
}

function button(label: string) {
  return [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => candidate.textContent?.trim() === label || candidate.textContent?.includes(label),
  );
}

function press(key: string) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  store = new WorkspaceSetupStore({ localeStore: { locale: "en" } } as never);
  store.hydrate({ available: true, setup: setupView() });
  harness.rootStore = {
    workspaceSetupStore: store,
    onboardingWizardStore: { isFirstStep: false, isBusy: false, back: harness.back },
  };
  harness.save.mockResolvedValue({ ok: true, data: { answers: {} } });
  harness.plan.mockResolvedValue({ ok: true, data: { planRevision: 1 } });
  harness.recordQuestion.mockResolvedValue({ ok: true, data: { recorded: true } });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("SetupQuestions", () => {
  it("asks who the owner works with and moves on as soon as one is picked", () => {
    render();
    expect(container.querySelector("#setup-question-pick-hint")).not.toBeNull();
    expect(container.querySelectorAll("kbd")).toHaveLength(3);

    act(() => container.querySelector<HTMLButtonElement>("#setup-workWith-clients")?.click());

    expect(store.answers.workWith?.value).toEqual({ format: "singleChoice", value: "clients" });
    expect(store.currentQuestion.id).toBe("purpose");
  });

  it("saves the answers with the next page and records which page the owner reached", async () => {
    render();
    expect(harness.recordQuestion).toHaveBeenCalledExactlyOnceWith({ setupId: SETUP_ID, question: "workWith" });
    expect(harness.save).not.toHaveBeenCalled();

    await act(async () => {
      container.querySelector<HTMLButtonElement>("#setup-workWith-clients")?.click();
      await Promise.resolve();
    });
    act(() => container.querySelector<HTMLButtonElement>("#setup-purpose-deals")?.click());

    expect(harness.save).toHaveBeenCalledExactlyOnceWith({
      setupId: SETUP_ID,
      answers: { workWith: { format: "singleChoice", value: "clients" } },
      followUpAnswers: [],
      draft: true,
    });
    expect(harness.recordQuestion).toHaveBeenCalledTimes(2);
    expect(harness.recordQuestion).toHaveBeenLastCalledWith({ setupId: SETUP_ID, question: "purpose" });
  });

  it("records no page while the answers behind a plan are changed", () => {
    store.hydrate({
      available: true,
      setup: setupView({
        status: "planned",
        plan: { status: "completed", error: null, revision: 1, plan: setupPlan(), ...PLAN_PROGRESS },
      }),
    });
    store.changeAnswer("purpose");
    render();

    expect(container.querySelector("#setup-question-purpose")).not.toBeNull();
    expect(harness.recordQuestion).not.toHaveBeenCalled();
  });

  it("goes on quietly when the page could not be recorded", async () => {
    harness.recordQuestion.mockRejectedValue(new Error("offline"));
    render();
    await act(() => Promise.resolve());

    expect(harness.captureError).toHaveBeenCalledOnce();
    act(() => container.querySelector<HTMLButtonElement>("#setup-workWith-clients")?.click());
    expect(store.currentQuestion.id).toBe("purpose");
  });

  it("picks a numbered answer with the keyboard", () => {
    render();

    press("2");

    expect(store.answers.workWith?.value).toEqual({ format: "singleChoice", value: "customers" });
    expect(store.currentQuestion.id).toBe("purpose");
  });

  it("offers starting empty instead of Back on the first question right after the profile", async () => {
    const startEmptyWorkspace = vi.fn().mockResolvedValue(undefined);
    harness.rootStore = {
      workspaceSetupStore: store,
      onboardingWizardStore: { isFirstStep: true, isBusy: false, back: harness.back, startEmptyWorkspace },
    };
    render();

    expect(button("Common.actions.back")).toBeUndefined();
    act(() => container.querySelector<HTMLButtonElement>("#setup-start-empty")?.click());
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
      (candidate) => candidate.textContent?.trim() === "WorkspaceSetup.empty.confirm",
    );
    expect(confirm).toBeDefined();
    await act(async () => {
      confirm?.click();
      await Promise.resolve();
    });

    expect(startEmptyWorkspace).toHaveBeenCalledOnce();
  });

  it("goes back to the previous wizard step from the first question when there is one", () => {
    render();

    act(() => button("Common.actions.back")?.click());

    expect(harness.back).toHaveBeenCalledOnce();
  });

  it("shows five things to track first and the rest on request", () => {
    store.setAnswer("workWith", { format: "singleChoice", value: "clients" });
    store.nextQuestion();
    render();

    expect(container.querySelectorAll('[role="checkbox"]')).toHaveLength(5);
    act(() => button("WorkspaceSetup.interview.showMore 6")?.click());
    expect(container.querySelectorAll('[role="checkbox"]')).toHaveLength(11);
  });

  it("says below a question that was left empty what is missing, until it has an answer", () => {
    render();

    press("Enter");
    expect(container.querySelector('[role="radiogroup"]')?.getAttribute("aria-invalid")).toBe("true");
    expect(reasonsOfInvalidControls(container)).toEqual(["Common.errors.mustNotBeBlank"]);

    press("1");
    expect(store.currentQuestion.id).toBe("purpose");
    expect(container.querySelector('[role="alert"]')).toBeNull();

    act(() => button("OnboardingWizard.continue")?.click());
    const group = container.querySelector('[role="group"]');
    const reason = container.querySelector('[role="alert"]');
    expect(reason?.textContent).toBe("Common.errors.mustNotBeBlank");
    expect(group?.getAttribute("aria-describedby")).toBe(reason?.id);

    act(() => container.querySelector<HTMLButtonElement>("#setup-purpose-deals")?.click());
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(group?.hasAttribute("aria-describedby")).toBe(false);
  });

  it("suggests the steps and keeps them when the owner continues", () => {
    store.setAnswer("workWith", { format: "singleChoice", value: "clients" });
    store.nextQuestion();
    store.setAnswer("purpose", { format: "multipleChoice", values: ["deals"], custom: [] });
    store.nextQuestion();
    render();

    const inputs = [...container.querySelectorAll<HTMLInputElement>("input")].map((input) => input.value);
    expect(inputs).toEqual(["Inquiry", "Proposal", "Won"]);
    act(() => button("OnboardingWizard.continue")?.click());

    expect(store.answers.mainSteps?.value).toEqual({
      format: "orderedList",
      items: [{ label: "Inquiry" }, { label: "Proposal" }, { label: "Won" }],
    });
    expect(store.currentQuestion.id).toBe("charge");
  });

  function openLastQuestion(workWith: "clients" | "ownWork") {
    store.setAnswer("workWith", { format: "singleChoice", value: workWith });
    store.setAnswer("purpose", { format: "multipleChoice", values: ["finances"], custom: [] });
    store.nextQuestion();
    store.nextQuestion();
    render();
    expect(store.currentQuestion.id).toBe("charge");
  }

  function startOptions() {
    return [...container.querySelectorAll('[id^="setup-existingData-"]')].map((option) => [
      option.id.replace("setup-existingData-", ""),
      option.getAttribute("aria-checked"),
      option.parentElement?.querySelector("label")?.textContent,
    ]);
  }

  async function showPlan() {
    await act(() => {
      button("WorkspaceSetup.interview.showPlan")?.click();
      return Promise.resolve();
    });
  }

  it("asks below the prices what the workspace starts with, example records chosen", () => {
    openLastQuestion("clients");

    expect(container.querySelector("#setup-pricing-fixedPrice")).not.toBeNull();
    expect([...container.querySelectorAll("h2")].map((title) => title.textContent)).toEqual([
      "WorkspaceSetup.questions.existingData.label",
    ]);
    expect(startOptions()).toEqual(
      [
        ["sampleData", "true"],
        ["ownList", "false"],
        ["empty", "false"],
      ].map(([id, checked]) => [
        id,
        checked,
        `WorkspaceSetup.options.existingData.${id}WorkspaceSetup.optionHints.existingData.${id}`,
      ]),
    );
  });

  it.each(["ownList", "empty"])("saves %s and shows the plan from the last question", async (choice) => {
    openLastQuestion("ownWork");
    expect(container.querySelector("#setup-pricing-fixedPrice")).toBeNull();

    harness.save.mockClear();
    act(() => container.querySelector<HTMLButtonElement>(`#setup-existingData-${choice}`)?.click());
    expect(harness.save).not.toHaveBeenCalled();
    await showPlan();

    expect(harness.save).toHaveBeenCalledWith(
      expect.objectContaining({
        answers: expect.objectContaining({ existingData: { format: "singleChoice", value: choice } }),
      }),
    );
    expect(harness.plan).toHaveBeenCalled();
  });

  it("goes on with the example records when they are the only question and nothing was clicked", async () => {
    openLastQuestion("ownWork");

    expect(container.querySelectorAll("h2")).toHaveLength(0);
    expect(container.querySelector("#setup-question-pick-hint")).toBeNull();
    await showPlan();

    expect(harness.save).toHaveBeenCalledWith(
      expect.objectContaining({
        answers: expect.objectContaining({ existingData: { format: "singleChoice", value: "sampleData" } }),
      }),
    );
  });
});
