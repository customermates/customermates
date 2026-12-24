import { afterEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { showToast } from "../store-toasts";

const t = (key: string, values?: Record<string, string | number>) =>
  values ? `${key} ${JSON.stringify(values)}` : key;

describe("showToast", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ["success", "error"],
    ["error", "success"],
  ] as const)("words a toast of the kind %s with the translator", (kind, other) => {
    showToast(kind, t, "Saved", { values: { count: 2 }, descriptionKey: "Details" });

    expect(toast[kind]).toHaveBeenCalledExactlyOnceWith('Saved {"count":2}', {
      description: "Details",
      action: undefined,
    });
    expect(toast[other]).not.toHaveBeenCalled();
  });

  it("shows the bare message when the caller names nothing else", () => {
    showToast("success", t, "Saved");

    expect(toast.success).toHaveBeenCalledExactlyOnceWith("Saved", { description: undefined, action: undefined });
  });

  it("opens the link of an action in a new tab that knows nothing of this page", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    showToast("error", t, "Failed", { action: { labelKey: "ReadMore", href: "https://example.com/help" } });

    const { action } = toast.error.mock.calls[0][1] as { action: { label: string; onClick: () => void } };
    expect(action.label).toBe("ReadMore");
    expect(open).not.toHaveBeenCalled();
    action.onClick();
    expect(open).toHaveBeenCalledExactlyOnceWith("https://example.com/help", "_blank", "noopener,noreferrer");
  });
});
