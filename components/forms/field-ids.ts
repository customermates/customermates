export function fieldErrorId(id: string): string {
  return `${id}-error`;
}

export function fieldHintId(id: string): string {
  return `${id}-hint`;
}

export function fieldDescribedBy(id: string, error?: string | null, hint?: unknown): string | undefined {
  const ids = [error ? fieldErrorId(id) : null, hint ? fieldHintId(id) : null].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}
