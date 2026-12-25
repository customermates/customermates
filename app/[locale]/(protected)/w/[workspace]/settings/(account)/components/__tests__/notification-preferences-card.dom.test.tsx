import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  save: vi.fn(),
  pause: vi.fn(),
  success: vi.fn(),
  report: vi.fn(),
}));

const translate = vi.hoisted(
  () => (key: string, values?: Record<string, string>) => (values ? `${key}:${Object.values(values).join(",")}` : key),
);

const localIsoDate = vi.hoisted(
  () => (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
);

vi.mock("next-intl", () => ({ useTranslations: () => translate }));
vi.mock("sonner", () => ({ toast: { success: harness.success, error: vi.fn() } }));
vi.mock("../../actions", () => ({
  setNotificationPreferencesAction: harness.save,
  setNotificationPauseAction: harness.pause,
}));
vi.mock("@/core/errors/report-application-error", () => ({ reportApplicationError: harness.report }));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatDescriptiveLongDate: localIsoDate }),
}));
vi.mock(import("@/core/utils/time-zone"), async (importOriginal) => ({
  ...(await importOriginal()),
  browserTimeZone: () => "America/New_York",
}));
vi.mock("@/components/forms/form-iso-date-picker", () => ({
  FormIsoDatePicker: ({
    min,
    value,
    onValueChange,
  }: {
    min?: string;
    value?: string;
    onValueChange?: (value: string) => void;
  }) =>
    createElement(
      "button",
      { type: "button", "data-testid": "pause-until", "data-min": min, onClick: () => onValueChange?.("2999-02-01") },
      value ?? "",
    ),
}));

import { NotificationPreferencesCard } from "../notification-preferences-card";

const MODES = { dueToday: "digest", replyReceived: "digest", ruleAlert: "instant" } as const;

let container: HTMLDivElement;
let root: Root;

function result(modes: Record<string, string>, pausedUntil: string | null = null) {
  return {
    ok: true,
    data: { preferences: Object.entries(modes).map(([kind, emailMode]) => ({ kind, emailMode })), pausedUntil },
  };
}

async function render(pausedUntil: string | null = null) {
  await act(async () => {
    root.render(createElement(NotificationPreferencesCard, { initial: result(MODES, pausedUntil).data as never }));
    await Promise.resolve();
  });
}

function rowOf(kind: string) {
  const row = container.querySelector<HTMLElement>(`[data-notification-kind="${kind}"]`);
  if (!row) throw new Error(`No row for ${kind}`);
  return row;
}

function choiceOf(kind: string, label: string) {
  const choice = [...rowOf(kind).querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (tab) => tab.textContent === label,
  );
  if (!choice) throw new Error(`No ${label} choice for ${kind}`);
  return choice;
}

async function choose(kind: string, label: string) {
  const choice = choiceOf(kind, label);
  act(() => void choice.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
  act(() => choice.focus());
  await act(() => Promise.resolve());
}

function pauseSwitch() {
  const toggle = container.querySelector<HTMLButtonElement>("#notification-pause");
  if (!toggle) throw new Error("No pause switch");
  return toggle;
}

async function clickPause() {
  await act(async () => {
    pauseSwitch().click();
    await Promise.resolve();
  });
}

function answersLater(action: typeof harness.save) {
  const answers: ((answer: unknown) => Promise<void>)[] = [];
  action.mockImplementation(
    () =>
      new Promise((resolve) => {
        answers.push((answer) =>
          act(async () => {
            resolve(answer);
            await Promise.resolve();
          }),
        );
      }),
  );
  return answers;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("NotificationPreferencesCard", () => {
  it("says that email is not configured instead of offering email choices on a server without a mail provider", async () => {
    await act(async () => {
      root.render(
        createElement(NotificationPreferencesCard, {
          initial: { ...result(MODES).data, emailConfigured: false } as never,
        }),
      );
      await Promise.resolve();
    });

    expect(container.querySelector("[data-notification-email-unconfigured]")?.textContent).toBe(
      "Notifications.preferences.emailNotConfigured",
    );
    expect(container.querySelectorAll("[data-notification-kind]")).toHaveLength(0);
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(0);
    expect(container.querySelector("#notification-pause")).toBeNull();
  });

  it("shows one row per kind with three choices and the mode each kind has", async () => {
    await render();

    const rows = [...container.querySelectorAll<HTMLElement>("[data-notification-kind]")];
    expect(rows.map((row) => row.dataset.notificationKind)).toEqual(["dueToday", "replyReceived", "ruleAlert"]);
    for (const row of rows) {
      expect([...row.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual([
        "Notifications.emailMode.instant",
        "Notifications.emailMode.digest",
        "Notifications.emailMode.off",
      ]);
      const describedBy = row.querySelector('[role="tablist"]')?.getAttribute("aria-describedby");
      expect(row.querySelector(`[id="${describedBy}"]`)?.textContent).toBe(
        `Notifications.kindHelp.${row.dataset.notificationKind}`,
      );
    }
    expect(
      [...container.querySelectorAll<HTMLElement>('[data-notification-kind="ruleAlert"] [role="tab"]')].map(
        (tab) => tab.dataset.state,
      ),
    ).toEqual(["active", "inactive", "inactive"]);
    expect(container.querySelector("table")).toBeNull();
    expect(container.querySelectorAll('[role="tab"][aria-controls]')).toHaveLength(0);
  });

  it("saves the one kind that changed and keeps the answer", async () => {
    harness.save.mockResolvedValue(result({ ...MODES, dueToday: "off" }));
    await render();

    await choose("dueToday", "Notifications.emailMode.off");

    expect(harness.save).toHaveBeenCalledWith({ preferences: [{ kind: "dueToday", emailMode: "off" }] });
    expect(choiceOf("dueToday", "Notifications.emailMode.off").dataset.state).toBe("active");
  });

  it("puts a choice back when saving fails", async () => {
    harness.save.mockResolvedValue({ ok: false, error: {} });
    await render();

    await choose("dueToday", "Notifications.emailMode.off");

    expect(choiceOf("dueToday", "Notifications.emailMode.digest").dataset.state).toBe("active");
  });

  it("takes a second choice while the first is being saved, and the focus stays on it", async () => {
    const answers = answersLater(harness.save);
    await render();

    await choose("dueToday", "Notifications.emailMode.off");
    await choose("replyReceived", "Notifications.emailMode.off");

    const first = choiceOf("dueToday", "Notifications.emailMode.off");
    const second = choiceOf("replyReceived", "Notifications.emailMode.off");
    expect(harness.save).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(second);
    expect(second.disabled).toBe(false);

    await answers[0](result({ ...MODES, dueToday: "off" }));
    expect([first, second].map((choice) => choice.dataset.state)).toEqual(["active", "active"]);

    await answers[1](result({ ...MODES, dueToday: "off", replyReceived: "off" }));
    expect([first, second].map((choice) => choice.dataset.state)).toEqual(["active", "active"]);
  });

  it("puts back only the choice that could not be saved", async () => {
    const answers = answersLater(harness.save);
    await render();

    await choose("dueToday", "Notifications.emailMode.off");
    await choose("replyReceived", "Notifications.emailMode.off");
    await answers[0]({ ok: false, error: {} });
    await answers[1](result({ ...MODES, replyReceived: "off" }));

    expect(choiceOf("dueToday", "Notifications.emailMode.digest").dataset.state).toBe("active");
    expect(choiceOf("replyReceived", "Notifications.emailMode.off").dataset.state).toBe("active");
  });

  it("stays as it was and says so when the server cannot be reached", async () => {
    const offline = new Error("offline");
    harness.save.mockRejectedValue(offline);
    harness.pause.mockRejectedValue(offline);
    await render();

    await choose("dueToday", "Notifications.emailMode.off");
    await clickPause();

    expect(harness.report.mock.calls).toEqual([[offline], [offline]]);
    expect(choiceOf("dueToday", "Notifications.emailMode.digest").dataset.state).toBe("active");
    expect(pauseSwitch().getAttribute("aria-checked")).toBe("false");
    expect(harness.success).not.toHaveBeenCalled();
  });

  it("takes a press on the pause while a choice is being saved", async () => {
    const choices = answersLater(harness.save);
    const pauses = answersLater(harness.pause);
    await render();

    await choose("dueToday", "Notifications.emailMode.off");
    await clickPause();
    expect(harness.pause).toHaveBeenCalledTimes(1);

    await choices[0](result({ ...MODES, dueToday: "off" }));
    await pauses[0](result({ ...MODES, dueToday: "off" }, "2999-01-01"));
    expect(choiceOf("dueToday", "Notifications.emailMode.off").dataset.state).toBe("active");
    expect(pauseSwitch().getAttribute("aria-checked")).toBe("true");
  });

  it("ignores a second press on the pause while it is being saved, without leaving the reach of the keyboard", async () => {
    const answers = answersLater(harness.pause);
    await render();

    await clickPause();
    await clickPause();

    expect(harness.pause).toHaveBeenCalledTimes(1);
    expect(pauseSwitch().disabled).toBe(false);
    expect(pauseSwitch().getAttribute("aria-disabled")).toBe("true");

    await answers[0](result(MODES, "2999-01-01"));
    expect(pauseSwitch().getAttribute("aria-checked")).toBe("true");
    expect(pauseSwitch().getAttribute("aria-disabled")).toBeNull();
  });

  it("pauses all emails on the server for a week and keeps the kinds as they are", async () => {
    harness.pause.mockImplementation(({ until }: { until: string }) => Promise.resolve(result(MODES, until)));
    await render();

    await clickPause();

    expect(harness.pause).toHaveBeenCalledTimes(1);
    const { until, timeZone } = harness.pause.mock.calls[0][0] as { until: string; timeZone: string };
    expect(until).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(timeZone).toBe("America/New_York");
    expect(harness.save).not.toHaveBeenCalled();
    expect(pauseSwitch().getAttribute("aria-checked")).toBe("true");
    expect(container.querySelector('[data-testid="pause-until"]')?.textContent).toBe(until);
    expect(choiceOf("ruleAlert", "Notifications.emailMode.instant").dataset.state).toBe("active");
    expect(choiceOf("ruleAlert", "Notifications.emailMode.instant").disabled).toBe(true);
    expect(harness.success).toHaveBeenCalledWith(`Notifications.preferences.pauseOn:${until}`);
  });

  it("shows a pause the server already holds and ends it from the switch", async () => {
    harness.pause.mockResolvedValue(result(MODES, null));
    await render("2999-01-01");
    expect(pauseSwitch().getAttribute("aria-checked")).toBe("true");

    await clickPause();

    expect(harness.pause).toHaveBeenCalledWith({ until: null, timeZone: "America/New_York" });
    expect(pauseSwitch().getAttribute("aria-checked")).toBe("false");
    expect(harness.success).toHaveBeenCalledWith("Notifications.preferences.pauseOff");
    expect(choiceOf("ruleAlert", "Notifications.emailMode.instant").disabled).toBe(false);
  });

  it("moves the end of a pause through the date picker", async () => {
    harness.pause.mockResolvedValue(result(MODES, "2999-02-01"));
    await render("2999-01-01");

    const picker = container.querySelector<HTMLButtonElement>('[data-testid="pause-until"]');
    if (!picker) throw new Error("No date picker");
    expect(picker.textContent).toBe("2999-01-01");
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect(picker.dataset.min).toBe(localIsoDate(tomorrow));
    await act(async () => {
      picker.click();
      await Promise.resolve();
    });

    expect(harness.pause).toHaveBeenCalledWith({ until: "2999-02-01", timeZone: "America/New_York" });
    expect(container.querySelector('[data-testid="pause-until"]')?.textContent).toBe("2999-02-01");
  });

  it("keeps the pause as it was when the server refuses the new end", async () => {
    harness.pause.mockResolvedValue({ ok: false, error: {} });
    await render("2999-01-01");

    await clickPause();

    expect(pauseSwitch().getAttribute("aria-checked")).toBe("true");
    expect(harness.success).not.toHaveBeenCalled();
  });
});
