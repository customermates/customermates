import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { IncomingWebhookDto } from "@/features/incoming-webhook/incoming-webhook.schema";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  root: {
    incomingWebhookActions: { manageIncomingWebhookAction: vi.fn() },
    incomingWebhookDeliveryActions: { getIncomingWebhookDeliveriesAction: vi.fn() },
  },
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.root }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatDescriptiveShortDateTime: (date: Date) => date.toISOString() }),
}));
vi.mock("@/components/modal/app-modal", () => ({
  AppModal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { IncomingWebhookDeliveries } from "../incoming-webhook-deliveries";

const WEBHOOK = { id: "30000000-0000-4000-8000-000000000001", name: "Typeform" } as IncomingWebhookDto;
const { getIncomingWebhookDeliveriesAction } = harness.root.incomingWebhookDeliveryActions;

let container: HTMLDivElement;
let root: Root;

async function open() {
  await act(async () => {
    root.render(<IncomingWebhookDeliveries webhook={WEBHOOK} onClose={vi.fn()} />);
    await Promise.resolve();
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

describe("IncomingWebhookDeliveries", () => {
  it("shows the log without a request that could write", async () => {
    getIncomingWebhookDeliveriesAction.mockResolvedValue({
      ok: true,
      data: {
        deliveries: [
          { id: "a", outcome: "updated", statusCode: 200, message: null, createdAt: "2026-11-01T08:00:00.000Z" },
        ],
      },
    });

    await open();

    expect(getIncomingWebhookDeliveriesAction).toHaveBeenCalledExactlyOnceWith({ id: WEBHOOK.id, limit: 50 });
    expect(harness.root.incomingWebhookActions.manageIncomingWebhookAction).not.toHaveBeenCalled();
    expect(container.textContent).toContain("IncomingWebhooks.outcomes.updated");
    expect(container.textContent).not.toContain("IncomingWebhooks.loading");
  });

  it("says when nothing has arrived yet", async () => {
    getIncomingWebhookDeliveriesAction.mockResolvedValue({ ok: true, data: { deliveries: [] } });

    await open();

    expect(container.textContent).toBe("IncomingWebhooks.noDeliveries");
  });
});
