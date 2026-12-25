import type { RootStore } from "@/core/stores/root.store";
import type { SidebarLayout } from "@/features/p13n/sidebar-layout.schema";

import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ upsertP13nAction: vi.fn(), toastZodErrorTree: vi.fn() }));

vi.mock("@/app/actions", () => ({ upsertP13nAction: harness.upsertP13nAction }));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: harness.toastZodErrorTree }));

import { SIDEBAR_P13N_ID } from "@/features/p13n/sidebar-layout.schema";

import { SidebarLayoutStore } from "../sidebar-layout.store";

const LAYOUT: SidebarLayout = { entries: [{ item: "dashboard" }], hidden: ["trash"] };

function createStore(appMode: string) {
  return new SidebarLayoutStore({ appMode, userStore: { user: { id: "user-1" } } } as unknown as RootStore);
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("sidebar layout store", () => {
  it("saves a changed sidebar for the person", async () => {
    harness.upsertP13nAction.mockResolvedValue({ ok: true });
    const store = createStore("cloud");

    await expect(store.save(LAYOUT)).resolves.toBe(true);

    expect(harness.upsertP13nAction).toHaveBeenCalledWith({ p13nId: SIDEBAR_P13N_ID, settings: LAYOUT });
    expect(store.layout).toEqual(LAYOUT);
  });

  it("goes back to the saved sidebar when the server refuses", async () => {
    harness.upsertP13nAction.mockResolvedValue({ ok: false, error: { errors: ["refused"] } });
    const store = createStore("cloud");

    await expect(store.save(LAYOUT)).resolves.toBe(false);

    expect(store.layout).toBeNull();
    expect(harness.toastZodErrorTree).toHaveBeenCalledOnce();
  });

  it("changes the sidebar in the shared demo without asking the server, which would refuse", async () => {
    const store = createStore("demo");

    await expect(store.save(LAYOUT)).resolves.toBe(true);

    expect(store.layout).toEqual(LAYOUT);
    expect(harness.upsertP13nAction).not.toHaveBeenCalled();
    expect(harness.toastZodErrorTree).not.toHaveBeenCalled();
  });
});
