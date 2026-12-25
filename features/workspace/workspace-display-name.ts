export function workspaceDisplayName(name: string | null | undefined, fallback: string): string {
  return name?.trim() || fallback;
}
