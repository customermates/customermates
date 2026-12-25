export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function jsonObject(value: unknown): Record<string, unknown> | null {
  return isJsonObject(value) ? value : null;
}

export function jsonObjectOrEmpty(value: unknown): Record<string, unknown> {
  return jsonObject(value) ?? {};
}
