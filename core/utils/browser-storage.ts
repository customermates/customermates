type StorageActor = { companyId: string; id: string };

export function actorScope(user: StorageActor | null | undefined): string | null {
  return user ? `${user.companyId}:${user.id}` : null;
}

export function readStoredJson(key: string | null): unknown {
  if (!key || typeof window === "undefined") return undefined;
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? undefined : JSON.parse(stored);
  } catch {
    return undefined;
  }
}

export function writeStoredJson(key: string | null, value: unknown): void {
  if (!key || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
