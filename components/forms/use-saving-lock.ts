import { useTouchInput } from "@/hooks/use-touch-input";

export function useSavingLock(saving: boolean) {
  const touchInput = useTouchInput();
  return { disabled: saving && touchInput, readOnly: saving && !touchInput };
}
