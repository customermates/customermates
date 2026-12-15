import type { ExternalToast } from "sonner";

import { captureError } from "./client-reporter";
import { isReportableError } from "./reportable-error";
import { isWorkspaceChangedError, isWorkspaceChangedFailure } from "./workspace-changed";
import { hasWorkspaceChanged, notifyIfWorkspaceChanged } from "./workspace-changed-notice";

export { notifyWorkspaceChanged, registerWorkspaceChangedHandler } from "./workspace-changed-notice";

type ApplicationErrorHandler = (error: unknown, options?: ExternalToast) => void;

let activeHandler: ApplicationErrorHandler | null = null;

export function isDemoEnvironment(): boolean {
  if (typeof window === "undefined") return false;

  return window.location.hostname.includes("demo");
}

export function registerApplicationErrorHandler(handler: ApplicationErrorHandler): () => void {
  activeHandler = handler;
  return () => {
    if (activeHandler === handler) activeHandler = null;
  };
}

function captureUnlessDemo(error: unknown): void {
  if (!isDemoEnvironment() && isReportableError(error)) captureError(error);
}

export function reportApplicationError(error: unknown, options?: ExternalToast): void {
  if (notifyIfWorkspaceChanged(error) || hasWorkspaceChanged()) return;

  captureUnlessDemo(error);

  activeHandler?.(error, ...(options ? [options] : []));
}

export function captureApplicationError(error: unknown): void {
  if (isWorkspaceChangedError(error) || isWorkspaceChangedFailure(error) || hasWorkspaceChanged()) return;

  captureUnlessDemo(error);
}

export function runUserAction(action: () => unknown): void {
  try {
    void Promise.resolve(action()).catch((error: unknown) => reportApplicationError(error));
  } catch (error) {
    reportApplicationError(error);
  }
}
