import { jsonObjectOrEmpty } from "@/core/utils/json-object";

export function requestField(source: unknown, key: string): string | null {
  const value = jsonObjectOrEmpty(source)[key];
  return typeof value === "string" ? value : null;
}
