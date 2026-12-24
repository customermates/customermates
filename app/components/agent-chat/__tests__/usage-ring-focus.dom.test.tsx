import type { ComponentType } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("mobx-react-lite", () => ({
  observer: <T extends ComponentType<any>>(component: T) => component,
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../agent-chat-store-context", () => ({
  useAgentChatStore: () => ({
    usage: {
      hasAllowance: true,
      usedPct: 20,
      multiplier: 10,
      plan: "business",
      resetAt: new Date("2026-08-15T10:30:00.000Z"),
      recentTurnPct: null,
      blockedReason: null,
    },
  }),
  useAgentChatUiTargets: () => ({ usageId: "agent-usage" }),
}));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatDayMonth: () => "15 Aug", formatAllowanceShare: () => "20%" }),
}));
vi.mock("@/app/components/upsell/plan-upsell-notice", () => ({ PlanUpsellNotice: () => null }));
vi.mock("@/components/modal/assistant-surface", () => ({ assistantSurfaceProps: () => ({}) }));

import { UsageRing } from "../usage-ring";

let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <>
        <textarea id="composer" />

        <UsageRing />
      </>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function element(id: string) {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found;
}

function content() {
  return document.querySelector<HTMLElement>('[data-slot="popover-content"]');
}

async function settle(run: () => void) {
  await act(async () => {
    run();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

function pointer(type: "mouseover" | "mouseout", target: HTMLElement) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: document.body }));
}

describe("UsageRing", () => {
  it("leaves the focus in the composer while the pointer passes over it", async () => {
    element("composer").focus();
    await settle(() => pointer("mouseover", element("agent-usage")));

    expect(content()).not.toBeNull();
    expect(document.activeElement).toBe(element("composer"));

    await settle(() => pointer("mouseout", content() as HTMLElement));

    expect(content()).toBeNull();
    expect(document.activeElement).toBe(element("composer"));
  });

  it("takes the focus when it is pressed and gives it back on Escape", async () => {
    element("agent-usage").focus();
    await settle(() => element("agent-usage").click());

    expect(content()).not.toBeNull();
    expect(document.activeElement).toBe(content());

    await settle(() =>
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );

    expect(content()).toBeNull();
    expect(document.activeElement).toBe(element("agent-usage"));
  });
});
