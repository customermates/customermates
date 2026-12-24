import { toast } from "sonner";

type ToastValues = Record<string, string | number>;

export type ToastOptions = {
  values?: ToastValues;
  descriptionKey?: string;
  action?: { labelKey: string; href: string };
};

export function showToast(
  kind: "success" | "error",
  t: (key: string, values?: ToastValues) => string,
  key: string,
  { values, descriptionKey, action }: ToastOptions = {},
): void {
  toast[kind](t(key, values), {
    description: descriptionKey ? t(descriptionKey) : undefined,
    action: action
      ? { label: t(action.labelKey), onClick: () => window.open(action.href, "_blank", "noopener,noreferrer") }
      : undefined,
  });
}
