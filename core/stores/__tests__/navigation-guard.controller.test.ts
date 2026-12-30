import { describe, it, expect, beforeEach, vi } from "vitest";
import { observable, runInAction } from "mobx";

import type { BaseFormStore } from "@/core/base/base-form.store";

import { NavigationGuardController } from "../navigation-guard.controller";

function makeStore(opts: { dirty?: boolean; guardEnabled?: boolean; loading?: boolean } = {}): BaseFormStore {
  return {
    hasUnsavedChanges: opts.dirty ?? false,
    isLoading: opts.loading ?? false,
    withUnsavedChangesGuard: opts.guardEnabled ?? true,
  } as unknown as BaseFormStore;
}

describe("NavigationGuardController", () => {
  let controller: NavigationGuardController;

  beforeEach(() => {
    controller = new NavigationGuardController();
  });

  it("runs navigate immediately when no stores are registered", () => {
    const navigate = vi.fn();
    const result = controller.tryNavigate(navigate);

    expect(result).toBe(true);
    expect(navigate).toHaveBeenCalledOnce();
    expect(controller.isPending).toBe(false);
  });

  it("runs navigate immediately when registered stores are clean", () => {
    controller.register(makeStore({ dirty: false }));
    const navigate = vi.fn();

    expect(controller.tryNavigate(navigate)).toBe(true);
    expect(navigate).toHaveBeenCalledOnce();
    expect(controller.isGuarding).toBe(false);
  });

  it("captures the navigation and surfaces the modal when any registered store is dirty", () => {
    controller.register(makeStore({ dirty: true }));
    const navigate = vi.fn();

    expect(controller.tryNavigate(navigate)).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(controller.isGuarding).toBe(true);
    expect(controller.isPending).toBe(true);
  });

  it("ignores stores that have opted out via withUnsavedChangesGuard=false", () => {
    controller.register(makeStore({ dirty: true, guardEnabled: false }));
    const navigate = vi.fn();

    expect(controller.tryNavigate(navigate)).toBe(true);
    expect(navigate).toHaveBeenCalledOnce();
    expect(controller.isGuarding).toBe(false);
  });

  it("guards if any one registered store is dirty (multi-store)", () => {
    controller.register(makeStore({ dirty: false }));
    controller.register(makeStore({ dirty: true }));
    controller.register(makeStore({ dirty: false }));

    expect(controller.isGuarding).toBe(true);
  });

  it("confirm() runs the captured navigation and clears pending state", () => {
    controller.register(makeStore({ dirty: true }));
    const navigate = vi.fn();
    controller.tryNavigate(navigate);

    controller.confirm();

    expect(navigate).toHaveBeenCalledOnce();
    expect(controller.pendingNavigation).toBeNull();
  });

  it("confirm() bypasses guards while running so wrapped routers don't recurse", () => {
    controller.register(makeStore({ dirty: true }));

    let recursionResult: boolean | null = null;
    const innerNavigate = vi.fn();
    const outerNavigate = vi.fn(() => {
      recursionResult = controller.tryNavigate(innerNavigate);
    });

    controller.tryNavigate(outerNavigate);
    controller.confirm();

    expect(outerNavigate).toHaveBeenCalledOnce();
    expect(innerNavigate).toHaveBeenCalledOnce();
    expect(recursionResult).toBe(true);
  });

  it("cancel() clears the captured navigation without running it", () => {
    controller.register(makeStore({ dirty: true }));
    const navigate = vi.fn();
    controller.tryNavigate(navigate);

    controller.cancel();

    expect(navigate).not.toHaveBeenCalled();
    expect(controller.pendingNavigation).toBeNull();
    expect(controller.isPending).toBe(false);
  });

  it("unregister() removes the store from the guard set", () => {
    const store = makeStore({ dirty: true });
    controller.register(store);
    expect(controller.isGuarding).toBe(true);

    controller.unregister(store);
    expect(controller.isGuarding).toBe(false);
  });

  it("keeps a store guarded until every registration is released", () => {
    const store = makeStore({ dirty: true });
    controller.register(store);
    controller.register(store);

    controller.unregister(store);
    expect(controller.isGuarding).toBe(true);

    controller.unregister(store);
    expect(controller.isGuarding).toBe(false);
  });

  it("runs a requested route refresh immediately when forms are clean", () => {
    const refresh = vi.fn();

    controller.requestRouteRefreshWhenSafe(refresh);

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("defers a requested route refresh until the dirty form becomes clean", () => {
    const store = observable({
      hasUnsavedChanges: true,
      isLoading: false,
      withUnsavedChangesGuard: true,
    });
    const refresh = vi.fn();
    controller.register(store as unknown as BaseFormStore);

    controller.requestRouteRefreshWhenSafe(refresh);
    expect(refresh).not.toHaveBeenCalled();

    runInAction(() => {
      store.hasUnsavedChanges = false;
    });

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("defers a route refresh while a registered form is saving", () => {
    const store = observable({
      hasUnsavedChanges: false,
      isLoading: true,
      withUnsavedChangesGuard: true,
    });
    const refresh = vi.fn();
    controller.register(store as unknown as BaseFormStore);

    controller.requestRouteRefreshWhenSafe(refresh);
    expect(refresh).not.toHaveBeenCalled();
    expect(controller.isGuarding).toBe(false);
    expect(controller.isRouteRefreshBlocked).toBe(true);

    runInAction(() => {
      store.isLoading = false;
    });

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("releases a deferred route refresh when the dirty form unregisters", () => {
    const store = observable({
      hasUnsavedChanges: true,
      isLoading: false,
      withUnsavedChangesGuard: true,
    });
    const refresh = vi.fn();
    controller.register(store as unknown as BaseFormStore);

    controller.requestRouteRefreshWhenSafe(refresh);
    controller.unregister(store as unknown as BaseFormStore);

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("coalesces deferred route refreshes and runs the latest callback", () => {
    const store = observable({
      hasUnsavedChanges: true,
      isLoading: false,
      withUnsavedChangesGuard: true,
    });
    const firstRefresh = vi.fn();
    const latestRefresh = vi.fn();
    controller.register(store as unknown as BaseFormStore);

    controller.requestRouteRefreshWhenSafe(firstRefresh);
    controller.requestRouteRefreshWhenSafe(latestRefresh);
    runInAction(() => {
      store.hasUnsavedChanges = false;
    });

    expect(firstRefresh).not.toHaveBeenCalled();
    expect(latestRefresh).toHaveBeenCalledOnce();
  });

  it("confirm() is a no-op when nothing is pending", () => {
    controller.register(makeStore({ dirty: true }));

    expect(() => controller.confirm()).not.toThrow();
    expect(controller.pendingNavigation).toBeNull();
  });

  describe("when the guard ends while its question is open", () => {
    function openQuestion() {
      const store = observable({ hasUnsavedChanges: true, isLoading: true, withUnsavedChangesGuard: true });
      const navigate = vi.fn();
      controller.register(store);
      expect(controller.tryNavigate(navigate)).toBe(false);
      return { navigate, store };
    }

    async function expectClosedOnThePage(navigate: () => void) {
      await Promise.resolve();
      expect(controller.isPending).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
    }

    it("closes the question and goes on once the changes are saved", async () => {
      const { navigate, store } = openQuestion();

      runInAction(() => {
        store.hasUnsavedChanges = false;
        controller.continueAfterSave();
      });

      expect(controller.isPending).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(navigate).toHaveBeenCalledOnce();
    });

    it("keeps the question when the save fails", async () => {
      const { navigate, store } = openQuestion();

      runInAction(() => {
        store.isLoading = false;
      });
      await Promise.resolve();

      expect(controller.isPending).toBe(true);
      expect(navigate).not.toHaveBeenCalled();
      controller.confirm();
      expect(navigate).toHaveBeenCalledOnce();
    });

    it("only closes the question when the changes are discarded elsewhere, even while loading", async () => {
      const { navigate, store } = openQuestion();

      runInAction(() => {
        store.hasUnsavedChanges = false;
      });

      await expectClosedOnThePage(navigate);
    });

    it("goes on with the last of two navigations once the changes are saved", async () => {
      const { navigate, store } = openQuestion();
      const latest = vi.fn();
      controller.tryNavigate(latest);

      runInAction(() => {
        store.hasUnsavedChanges = false;
        controller.continueAfterSave();
      });
      await Promise.resolve();

      expect(navigate).not.toHaveBeenCalled();
      expect(latest).toHaveBeenCalledOnce();
    });

    it("only closes the question when the store is no longer registered", async () => {
      const { navigate, store } = openQuestion();

      controller.unregister(store);

      await expectClosedOnThePage(navigate);
    });

    it("only closes the question when the store stops guarding", async () => {
      const { navigate, store } = openQuestion();

      runInAction(() => {
        store.withUnsavedChangesGuard = false;
      });

      await expectClosedOnThePage(navigate);
    });

    it("keeps the question while another store still has unsaved changes", async () => {
      const { navigate, store } = openQuestion();
      const other = observable({ hasUnsavedChanges: true, isLoading: false, withUnsavedChangesGuard: true });
      controller.register(other);

      runInAction(() => {
        store.hasUnsavedChanges = false;
        controller.continueAfterSave();
      });
      await Promise.resolve();
      expect(controller.isPending).toBe(true);

      runInAction(() => {
        other.hasUnsavedChanges = false;
      });

      await expectClosedOnThePage(navigate);
    });

    it("does not go anywhere after a save when the question was already answered with staying", async () => {
      const { navigate, store } = openQuestion();
      controller.cancel();

      runInAction(() => {
        store.hasUnsavedChanges = false;
        controller.continueAfterSave();
      });

      await expectClosedOnThePage(navigate);
    });
  });

  it("leaves the document without asking again once a full navigation has started", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    controller.register(makeStore({ dirty: true }));
    expect(controller.isGuarding).toBe(true);

    controller.navigateDocument("/de/dashboard");

    expect(assign).toHaveBeenCalledWith("/de/dashboard");
    expect(controller.isGuarding).toBe(false);
    expect(controller.isPending).toBe(false);
    vi.unstubAllGlobals();
  });
});
