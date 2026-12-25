import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { SetupProgress } from "../navigation-data";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).map(String).join("|")})` : key,
}));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ href, children, ...rest }: { href: string; children: ReactNode; [key: string]: unknown }) => (
    <a data-trial-reminder={rest["data-trial-reminder"] as string | undefined} href={href}>
      {children}
    </a>
  ),
}));

const store = vi.hoisted(() => ({
  apps: { isReady: false, items: [] as unknown[] },
  accounts: { isReady: false, items: [] as unknown[] },
  recordListeners: new Set<() => Promise<void>>(),
  getContactsStep: vi.fn(),
}));
vi.mock("@/core/stores/root-store.provider", () => {
  const recordWorkspaceStore = {
    subscribe: (listener: () => Promise<void>) => {
      store.recordListeners.add(listener);
      return () => store.recordListeners.delete(listener);
    },
  };
  return {
    useRootStore: () => ({
      connectedAppsStore: store.apps,
      connectedAccountsStore: store.accounts,
      recordWorkspaceStore,
    }),
  };
});
vi.mock("../actions", () => ({ getContactsStepAction: store.getContactsStep }));

import { GetStartedSidebarCard } from "../get-started-sidebar-card";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DISMISS_KEY = "customermates:get-started-dismissed:company-a";
const DISMISS_COOKIE = "get_started_dismissed_company-a";
const NOTHING_DONE: SetupProgress = { contacts: null, agentConnected: false, inboxConnected: false };
const CONTACTS_OPEN: SetupProgress = { ...NOTHING_DONE, contacts: { typeId: "contacts", added: false } };

let container: HTMLDivElement;
let root: Root;

function card(trialDaysLeft: number | null, setupProgress: SetupProgress | null = NOTHING_DONE) {
  return (
    <GetStartedSidebarCard
      canOpenBilling
      setupProgress={setupProgress}
      trialDaysLeft={trialDaysLeft}
      workspaceKey="company-a"
    />
  );
}

function render(trialDaysLeft: number | null, setupProgress?: SetupProgress | null) {
  act(() => root.render(card(trialDaysLeft, setupProgress)));
}

const checklist = () => container.querySelector("[data-get-started-card]");
const reminder = () => container.querySelector("[data-trial-reminder]");

beforeEach(() => {
  window.localStorage.clear();
  document.cookie = `${DISMISS_COOKIE}=; path=/; max-age=0`;
  Object.assign(store.apps, { isReady: false, items: [] });
  Object.assign(store.accounts, { isReady: false, items: [] });
  store.recordListeners.clear();
  store.getContactsStep.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("get started sidebar card", () => {
  it("arrives with the page, so that it never moves the links above it afterwards", () => {
    expect(renderToString(card(12))).toContain("data-get-started-card");
    expect(renderToString(card(12, null))).not.toContain("data-get-started-card");
    expect(renderToString(card(12, null))).toContain("data-trial-reminder");
  });

  it("lists the setup steps and the plan step while setup is open", () => {
    render(12);

    expect(checklist()?.textContent).toContain("AgentStart.stepPlan");
    expect(checklist()?.textContent).toContain("AgentStart.daysLeft(12)");
    expect(reminder()).toBeNull();
  });

  it("links the agent step to Settings, Connections instead of handing out a setup prompt", () => {
    render(12);

    const agentStep = [...(checklist()?.querySelectorAll("a") ?? [])].find((link) =>
      link.textContent?.includes("AgentStart.stepAgent"),
    );
    expect(agentStep?.getAttribute("href")).toBe("/settings/connections");
    expect(checklist()?.querySelector("button[data-agent-start-pill]")).toBeNull();
  });

  it("starts with the contacts and opens their import", () => {
    render(3, CONTACTS_OPEN);

    const first = checklist()?.querySelector("a");
    expect(first?.textContent).toContain("AgentStart.stepContacts");
    expect(first?.getAttribute("href")).toBe("/records/contacts?import=true");
    expect(checklist()?.textContent).toContain("AgentStart.progress(0|3)");
  });

  it("ticks the contacts off as soon as the first own one is there", async () => {
    render(3, CONTACTS_OPEN);
    const recordsChanged = () => act(() => Promise.all([...store.recordListeners].map((listener) => listener())));

    store.getContactsStep.mockResolvedValue({ ok: true, data: { typeId: "contacts", added: false } });
    await recordsChanged();
    expect(checklist()?.textContent).toContain("AgentStart.progress(0|3)");

    store.getContactsStep.mockResolvedValue({ ok: true, data: { typeId: "contacts", added: true } });
    await recordsChanged();
    expect(checklist()?.textContent).toContain("AgentStart.progress(1|3)");
    expect(checklist()?.querySelector("a")?.getAttribute("href")).toBe("/records/contacts");
    expect(store.recordListeners.size).toBe(0);
  });

  it("asks for nothing after a change of records when the contacts are no open step", () => {
    render(3);
    expect(store.recordListeners.size).toBe(0);

    render(3, CONTACTS_OPEN);
    expect(store.recordListeners.size).toBe(1);
    act(() => checklist()?.querySelector("button")?.click());
    expect(store.recordListeners.size).toBe(0);
  });

  it("leaves the plan step to the trial card in the last days of the trial", () => {
    render(3);

    expect(checklist()?.textContent).not.toContain("AgentStart.stepPlan");
    expect(checklist()?.textContent).toContain("AgentStart.progress(0|2)");
  });

  it("counts what the page says is connected", () => {
    render(3, { ...NOTHING_DONE, agentConnected: true });

    expect(checklist()?.textContent).toContain("AgentStart.progress(1|2)");
  });

  it("leaves out a step that the member does not have", () => {
    render(3, { ...NOTHING_DONE, agentConnected: null });

    expect(checklist()?.textContent).not.toContain("AgentStart.stepAgent");
    expect(checklist()?.textContent).toContain("AgentStart.stepInbox");
    expect(checklist()?.textContent).toContain("AgentStart.progress(0|1)");
  });

  it("stays away from a member without a step, also after Settings has loaded its lists", () => {
    Object.assign(store.accounts, { isReady: true, items: [] });
    render(3, { contacts: null, agentConnected: null, inboxConnected: null });

    expect(container.innerHTML).toBe("");
  });

  it("follows the lists of Settings, Connections once somebody has opened them", () => {
    Object.assign(store.accounts, { isReady: true, items: [{}] });
    render(3);
    expect(checklist()?.textContent).toContain("AgentStart.progress(1|2)");

    Object.assign(store.apps, { isReady: true, items: [] });
    render(3, { contacts: null, agentConnected: true, inboxConnected: true });
    expect(checklist()?.textContent).toContain("AgentStart.progress(1|2)");
  });

  it("keeps a one-line trial reminder linking to billing once the checklist is hidden", () => {
    render(12);
    act(() => checklist()?.querySelector("button")?.click());

    expect(checklist()).toBeNull();
    expect(reminder()?.getAttribute("href")).toBe("/settings/billing");
    expect(reminder()?.textContent).toContain("Subscription.status.trialDaysLeft(12)");
    expect(reminder()?.textContent).toContain("AgentStart.stepPlan");
  });

  it("remembers a hidden checklist in the browser and for the next page", () => {
    render(12);
    act(() => checklist()?.querySelector("button")?.click());

    expect(window.localStorage.getItem(DISMISS_KEY)).toBe("1");
    expect(document.cookie).toContain(`${DISMISS_COOKIE}=true`);
  });

  it("hides a checklist that only this browser knows to be hidden and tells the next page", () => {
    window.localStorage.setItem(DISMISS_KEY, "1");
    render(12);

    expect(checklist()).toBeNull();
    expect(reminder()).not.toBeNull();
    expect(document.cookie).toContain(`${DISMISS_COOKIE}=true`);
  });

  it("keeps the reminder once every setup step is done", () => {
    render(12, { contacts: { typeId: "contacts", added: true }, agentConnected: true, inboxConnected: true });

    expect(checklist()).toBeNull();
    expect(reminder()).not.toBeNull();
  });

  it("shows nothing outside a trial or in its last days once the checklist is hidden", () => {
    render(null, null);
    expect(container.innerHTML).toBe("");

    render(3, null);
    expect(container.innerHTML).toBe("");
  });
});
