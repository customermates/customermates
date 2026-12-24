export type DateIdCursor = { createdAt: Date; id: string };

type DateIdCursorOutcome = { valid: true; cursor: DateIdCursor | null } | { valid: false };

export function encodeDateIdCursor({ createdAt, id }: DateIdCursor): string {
  return Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), id }), "utf8").toString("base64url");
}

function parseCursorJson(cursor: string): unknown {
  try {
    return JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function decodeDateIdCursor(cursor: string | null | undefined): DateIdCursorOutcome {
  if (!cursor) return { valid: true, cursor: null };

  const value = parseCursorJson(cursor);
  if (typeof value !== "object" || value === null) return { valid: false };

  const { createdAt, id } = value as { createdAt?: unknown; id?: unknown };
  if (typeof createdAt !== "string" || typeof id !== "string" || !id) return { valid: false };

  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return { valid: false };

  return { valid: true, cursor: { createdAt: date, id } };
}
