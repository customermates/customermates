import type { ReactElement } from "react";
import type { BaseModalStore } from "@/core/base/base-modal.store";
import type { RootStore } from "@/core/stores/root.store";

import { act, createElement, Fragment, StrictMode, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { vi } from "vitest";

import { RootStoreContext } from "@/core/stores/root-store.provider";

type ShellProps = { closeAllModals: () => void; page: ReactElement | null; pathname: string };

function Shell({ closeAllModals, page, pathname }: ShellProps) {
  const previousPathname = useRef(pathname);
  useLayoutEffect(() => {
    if (previousPathname.current !== pathname) closeAllModals();
    previousPathname.current = pathname;
  }, [closeAllModals, pathname]);
  return createElement(Fragment, { key: pathname }, page);
}

/** One page of a workspace at a time, in its shell: when the path changes, the open windows close and the page goes. */
export class WorkspaceVisit {
  readonly windows = new Set<BaseModalStore>();
  readonly rootStore: RootStore;
  private readonly host = document.body.appendChild(document.createElement("div"));
  private readonly root = createRoot(this.host);

  constructor(stores: (rootStore: RootStore) => Record<string, unknown>) {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("ResizeObserver", function ResizeObserver() {
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    });
    const rootStore = {
      registerModalStore: (store: BaseModalStore) => this.windows.add(store),
      unregisterModalStore: (store: BaseModalStore) => this.windows.delete(store),
      closeAllModals: this.closeAllModals,
    } as unknown as RootStore;
    this.rootStore = Object.assign(rootStore, stores(rootStore));
  }

  get openWindows() {
    return [...this.windows].filter((store) => store.isOpen);
  }

  open = (pathname: string, page: ReactElement | null) =>
    act(async () => {
      const shell = createElement(Shell, { closeAllModals: this.closeAllModals, page, pathname });
      const provided = createElement(RootStoreContext.Provider, { value: this.rootStore }, shell);
      this.root.render(createElement(StrictMode, null, provided));
      await Promise.resolve();
    });

  leave = () => this.open("/elsewhere", null);

  end() {
    act(() => this.root.unmount());
    this.host.remove();
    vi.unstubAllGlobals();
  }

  private closeAllModals = () => {
    for (const store of this.openWindows) store.close();
  };
}
