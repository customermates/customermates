import { toast } from "sonner";

export const AUTOMATION_ERROR_TOAST_ID = "automation-builder-error";

export function showAutomationError(message: string): void {
  toast.error(message, { id: AUTOMATION_ERROR_TOAST_ID });
}

export function dismissAutomationError(): void {
  toast.dismiss(AUTOMATION_ERROR_TOAST_ID);
}
