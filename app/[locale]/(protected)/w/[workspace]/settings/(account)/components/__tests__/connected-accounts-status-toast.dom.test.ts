import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  search: "",
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(harness.search) }));
vi.mock("sonner", () => ({ toast: { success: harness.success, error: harness.error } }));

import { ConnectedAccountsStatusToast } from "../connected-accounts-status-toast";

const CONNECTIONS_PATH = "/en/w/atlas/settings/connections";

let container: HTMLDivElement;
let root: Root;

async function returnFromProvider(search: string) {
  harness.search = search;
  window.history.replaceState(null, "", `${CONNECTIONS_PATH}?${search}`);
  await act(async () => {
    root.render(createElement(ConnectedAccountsStatusToast));
    await Promise.resolve();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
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

describe("ConnectedAccountsStatusToast", () => {
  it("confirms a new connection and cleans the address", async () => {
    await returnFromProvider("account_id=acc_1&status=CREATION_SUCCESS");

    expect(harness.success).toHaveBeenCalledOnce();
    expect(harness.error).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe(CONNECTIONS_PATH);
  });

  it("names a failed connection and keeps the rest of the address", async () => {
    await returnFromProvider("error_type=errors/expired_link&tab=inbox");

    expect(harness.error).toHaveBeenCalledOnce();
    expect(harness.success).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?tab=inbox");
  });

  it("stays quiet without a result of the provider", async () => {
    await returnFromProvider("tab=inbox");

    expect(harness.success).not.toHaveBeenCalled();
    expect(harness.error).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?tab=inbox");
  });
});
