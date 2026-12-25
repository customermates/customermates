export const FILTER_DAY_PRESETS: readonly number[] = [7, 30, 90, 365];

export function filterInputStateClass(isValid: boolean): string {
  return isValid ? "border-primary bg-primary/10" : "border-input";
}

export function filterButtonStateClass(isValid: boolean): string {
  return isValid ? "border-primary bg-primary/10 hover:bg-primary/15" : "border-input";
}
