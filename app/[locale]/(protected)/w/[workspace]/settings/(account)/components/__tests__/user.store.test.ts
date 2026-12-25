import type { RootStore } from "@/core/stores/root.store";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";

const harness = vi.hoisted(() => ({ updateUserAction: vi.fn(), toastZodErrorTree: vi.fn() }));

vi.mock("../../actions", () => ({ updateUserAction: harness.updateUserAction }));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: harness.toastZodErrorTree }));

import { UserStore } from "../user.store";

function createStore(appMode: string) {
  const store = new UserStore({
    appMode,
    profileSettingsStore: { onInitOrRefresh: vi.fn() },
  } as unknown as RootStore);
  store.user = createMockUser();
  store.applyDisplayLanguage = vi.fn();
  return store;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("user store", () => {
  it("saves theme and language on the profile", async () => {
    harness.updateUserAction.mockResolvedValue({ ok: true, data: {} });
    const store = createStore("cloud");

    await store.updateTheme("dark");
    await store.updateDisplayLanguage("de", "/dashboard");

    expect(harness.updateUserAction.mock.calls).toEqual([[{ theme: "dark" }], [{ displayLanguage: "de" }]]);
    expect(store.applyDisplayLanguage).toHaveBeenCalledWith("de", "/dashboard");
  });

  it("switches theme and language in the shared demo without asking the server, which would refuse", async () => {
    const store = createStore("demo");

    await store.updateTheme("dark");
    await store.updateDisplayLanguage("de", "/dashboard");

    expect(store.applyDisplayLanguage).toHaveBeenCalledWith("de", "/dashboard");
    expect(harness.updateUserAction).not.toHaveBeenCalled();
    expect(harness.toastZodErrorTree).not.toHaveBeenCalled();
  });
});
