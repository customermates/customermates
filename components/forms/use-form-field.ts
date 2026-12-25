import { useTranslations } from "next-intl";

import { useTouchInput } from "@/hooks/use-touch-input";

import { useAppForm } from "./form-context";

export function useFormFieldErrors(id: string, ownError?: string) {
  const errors = useAppForm()?.getError(id);
  const message = ownError ?? errors?.join(" ");
  return { hasError: Boolean(message), message: message || undefined };
}

export function useFormFieldItemErrors(id: string, itemCount: number) {
  const store = useAppForm();
  const items = Array.from({ length: itemCount }, (_, index) => store?.getError(`${id}[${index}]`) ?? []);
  const message = [...new Set([...(store?.getError(id) ?? []), ...items.flat()])].join(" ");
  return {
    itemErrors: items.map((errors) => errors.length > 0),
    hasError: Boolean(message),
    message: message || undefined,
  };
}

export function useTextFieldLock({ disabled, readOnly }: { disabled?: boolean; readOnly?: boolean }) {
  const store = useAppForm();
  const touchInput = useTouchInput();
  const isSaving = Boolean(store?.isLoading);
  const isDisabled = Boolean(disabled || (isSaving && touchInput));
  const isLocked = isDisabled || Boolean(readOnly || store?.isReadOnly);
  return { isDisabled, isLocked, isReadOnly: !isDisabled && (isLocked || isSaving) };
}

export function useChoiceFieldLock({ disabled, readOnly }: { disabled?: boolean; readOnly?: boolean }) {
  const store = useAppForm();
  const isDisabled = Boolean(disabled);
  const isSaving = !isDisabled && Boolean(store?.isLoading);
  const isReadOnly = !isDisabled && !isSaving && Boolean(readOnly || store?.isReadOnly);
  return { isDisabled, isSaving, isReadOnly, canEdit: !isDisabled && !isSaving && !isReadOnly };
}

export function useResolvedFieldLabel(id: string, label: string | null | undefined) {
  const t = useTranslations();

  if (label === null) return undefined;
  if (label !== undefined) return label;

  return t(`Common.inputs.${id}`);
}
