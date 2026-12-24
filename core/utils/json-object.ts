export function jsonObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function jsonObjectOrEmpty(value: unknown): Record<string, unknown> {
  return jsonObject(value) ?? {};
}
