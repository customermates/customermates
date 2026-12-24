import type { RootStore } from "../stores/root.store";

import { hasWorkspaceChanged } from "../errors/workspace-changed-notice";

import { showToast, type ToastOptions } from "./store-toasts";

export abstract class BaseStore {
  constructor(public readonly rootStore: RootStore) {}

  protected t = (key: string, values?: Record<string, unknown>): string =>
    this.rootStore.localeStore.getTranslation(key, values);

  protected toastSuccess = (key: string, options?: ToastOptions): void => {
    showToast("success", this.t, key, options);
  };

  protected toastError = (key: string, options?: ToastOptions): void => {
    if (!hasWorkspaceChanged()) showToast("error", this.t, key, options);
  };
}
