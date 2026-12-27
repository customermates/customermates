export function failureCode(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const code = (body as { error?: { issues?: Array<{ customCode?: unknown }> } }).error?.issues?.[0]?.customCode;
  return typeof code === "string" ? code : undefined;
}
