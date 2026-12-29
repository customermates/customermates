import type { RootStore } from "@/core/stores/root.store";

import { beforeEach, describe, expect, it, vi } from "vitest";

const legalActions = vi.hoisted(() => ({
  acceptLegalDocumentsAction: vi.fn(),
}));
const toasts = vi.hoisted(() => ({ toastZodErrorTree: vi.fn() }));

vi.mock("@/app/[locale]/(protected)/w/[workspace]/legal-update/actions", () => legalActions);
vi.mock("@/core/utils/toast-zod-error-tree", () => toasts);

import { LoadingOverlayStore } from "@/components/shared/loading-overlay.store";
import { LegalUpdateStore } from "../legal-update.store";

function setup() {
  const loadingOverlayStore = new LoadingOverlayStore();
  const rootStore = { loadingOverlayStore } as RootStore;
  return { loadingOverlayStore, store: new LegalUpdateStore(rootStore) };
}

describe("LegalUpdateStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resets and owns the explicit acceptance checkbox", () => {
    const { store } = setup();

    store.setChecked(true);
    expect(store.checked).toBe(true);

    store.onInitOrRefresh();
    expect(store.checked).toBe(false);
  });

  it("does not call the acceptance action while unchecked", async () => {
    const { store } = setup();

    await store.accept(false);

    expect(legalActions.acceptLegalDocumentsAction).not.toHaveBeenCalled();
  });

  it("accepts through the loading overlay with the fixed server-action input", async () => {
    let finish!: (value: { ok: true; data: { agreeToLegalDocuments: true } }) => void;
    legalActions.acceptLegalDocumentsAction.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { loadingOverlayStore, store } = setup();
    store.setChecked(true);

    const pending = store.accept(false);
    expect(loadingOverlayStore.isLoading).toBe(true);
    expect(legalActions.acceptLegalDocumentsAction).toHaveBeenCalledWith({
      agreeToLegalDocuments: true,
    });

    finish({ ok: true, data: { agreeToLegalDocuments: true } });
    await pending;
    expect(loadingOverlayStore.isLoading).toBe(false);
  });

  it("sends the transfer only when the page showed it", async () => {
    legalActions.acceptLegalDocumentsAction.mockResolvedValue({ ok: true, data: { agreeToLegalDocuments: true } });
    const { store } = setup();
    store.setChecked(true);

    await store.accept(true);

    expect(legalActions.acceptLegalDocumentsAction).toHaveBeenCalledWith({
      agreeToLegalDocuments: true,
      agreeToSubscriptionMove: true,
    });
  });

  it("shows the established validation toast when acceptance fails", async () => {
    const error = { errors: ["acceptance failed"] };
    legalActions.acceptLegalDocumentsAction.mockResolvedValue({
      ok: false,
      error,
    });
    const { store } = setup();
    store.setChecked(true);

    await store.accept(false);

    expect(toasts.toastZodErrorTree).toHaveBeenCalledWith(error);
  });
});
