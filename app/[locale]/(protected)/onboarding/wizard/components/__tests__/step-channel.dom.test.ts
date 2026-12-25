import type { Root } from "react-dom/client";

import { observable, runInAction } from "mobx";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ rootStore: null as unknown, search: "" }));

vi.mock("next-intl", () => {
  const t = (key: string) => key;
  t.rich = (key: string, values: { connect: (chunks: string) => unknown }) => values.connect(key);
  return { useTranslations: () => t };
});
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(harness.search) }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  reportApplicationError: vi.fn(),
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connected-accounts.store", () => ({
  SYNC_POLL_GRACE_MS: 90_000,
}));

import { StepChannel } from "../step-channel";

const FINISHING = "onboarding-channel-finishing";
const FAILED = "onboarding-channel-failed";
const ACCOUNT = {
  id: "account",
  isOwner: true,
  provider: "google",
  displayName: "Mia",
  emailAddress: "mia@example.test",
};

let container: HTMLDivElement;
let root: Root;
const connectAgent = vi.fn();
const connectChannel = vi.fn();
const startSyncPolling = vi.fn();
const stopSyncPolling = vi.fn();

const textOf = (id: string) => container.querySelector(`#${id}`)?.textContent ?? null;

function returnWith(search: string, items: object[] = []) {
  harness.search = search;
  harness.rootStore = {
    onboardingWizardStore: {
      connectAgent,
      connectChannel,
      isInitializing: false,
      isSaving: false,
      isSubmitting: false,
    },
    connectedAccountsStore: {
      ensureLoaded: vi.fn().mockResolvedValue(undefined),
      items,
      startSyncPolling,
      stopSyncPolling,
    },
  };
  act(() => root.render(createElement(StepChannel, { email: "mia@example.test" })));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

const wait = (milliseconds: number) =>
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("StepChannel for people who work with an AI app", () => {
  it.each([
    ["without a connected account", [], true],
    ["with a connected account", [ACCOUNT], false],
  ])("leads to the page for the app %s", (_name, items, skipped) => {
    returnWith("", items);
    act(() => container.querySelector<HTMLButtonElement>("#onboarding-connect-agent")?.click());

    expect(connectAgent).toHaveBeenCalledExactlyOnceWith(skipped);
  });
});

describe("StepChannel after the provider's sign-in", () => {
  it("names the reason of a refused sign-in and starts the same channel again", () => {
    returnWith("channelConnected=linkedin_sales_navigator&error_type=errors/invalid_credentials");

    expect(textOf(FAILED)).toContain("ConnectedAccountsCard.invalidCredentialsToastTitle");
    expect(textOf(FAILED)).toContain("ConnectedAccountsCard.invalidCredentialsToastDescription");
    expect(textOf(FINISHING)).toBeNull();
    expect(startSyncPolling).not.toHaveBeenCalled();

    act(() => container.querySelector<HTMLButtonElement>("#onboarding-channel-retry")?.click());
    expect(connectChannel).toHaveBeenCalledExactlyOnceWith("linkedin_sales_navigator");
  });

  it("stops waiting when the account does not arrive", () => {
    returnWith("channelConnected=google&account_id=acc_1");

    expect(startSyncPolling).toHaveBeenCalledTimes(1);
    wait(89_000);
    expect(textOf(FINISHING)).toBe("OnboardingWizard.channel.finishing");
    expect(textOf(FAILED)).toBeNull();

    wait(1_000);
    expect(textOf(FINISHING)).toBeNull();
    expect(textOf(FAILED)).toContain("ConnectedAccountsCard.failedToastTitle");

    wait(180_000);
    expect(startSyncPolling).toHaveBeenCalledTimes(2);
  });

  it("keeps looking once more after the wait and shows an account that comes late", () => {
    const items = observable.array<object>([]);
    returnWith("channelConnected=google&account_id=acc_1", items);
    wait(90_000);
    expect(startSyncPolling).toHaveBeenCalledTimes(2);

    act(() => {
      runInAction(() => items.push(ACCOUNT));
    });
    expect(textOf("onboarding-channel-connected")).toContain("Mia");
    expect(textOf(FAILED)).toBeNull();

    wait(180_000);
    expect(startSyncPolling).toHaveBeenCalledTimes(2);
  });

  it("announces an account that comes late and keeps the focus of the failure that it replaces", () => {
    const items = observable.array<object>([]);
    returnWith("channelConnected=google&account_id=acc_1", items);
    wait(90_000);
    expect(textOf("onboarding-channel-arrived")).toBe("");
    container.querySelector<HTMLButtonElement>("#onboarding-channel-retry")?.focus();

    act(() => {
      runInAction(() => items.push(ACCOUNT));
    });
    expect(textOf("onboarding-channel-arrived")).toBe("OnboardingWizard.channel.connectedLabel: Mia");
    expect(document.activeElement?.id).toBe("onboarding-channel-connected");
  });

  it("leaves the focus where somebody is working when an account comes late", () => {
    const items = observable.array<object>([]);
    returnWith("channelConnected=google&account_id=acc_1", items);
    wait(90_000);
    container.querySelector<HTMLButtonElement>("#onboarding-channel-outlook")?.focus();

    act(() => {
      runInAction(() => items.push(ACCOUNT));
    });
    expect(document.activeElement?.id).toBe("onboarding-channel-outlook");
  });

  it("shows neither a wait nor a failure once the account is there", () => {
    returnWith("channelConnected=google&account_id=acc_1", [ACCOUNT]);

    wait(90_000);
    expect(textOf("onboarding-channel-connected")).toContain("Mia");
    expect(textOf(FINISHING)).toBeNull();
    expect(textOf(FAILED)).toBeNull();
  });

  it("offers the channels without a message before anything was connected", () => {
    returnWith("");

    expect(container.querySelector("#onboarding-channel-google")).not.toBeNull();
    expect(textOf(FINISHING)).toBeNull();
    expect(textOf(FAILED)).toBeNull();
    expect(startSyncPolling).not.toHaveBeenCalled();
  });
});
