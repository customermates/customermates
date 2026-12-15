export function likePattern(value: string, match: "contains" | "startsWith"): string {
  const escaped = value.replace(/[\\%_]/g, "\\$&");
  return match === "contains" ? `%${escaped}%` : `${escaped}%`;
}
