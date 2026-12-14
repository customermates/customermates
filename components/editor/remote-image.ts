const INLINE_SOURCE = /^(?:data|blob):/i;

const loadedRemoteSources = new Set<string>();

export function isOwnImageSource(src: string, origin: string | null): boolean {
  const source = src.trim();
  if (!source) return true;
  if (INLINE_SOURCE.test(source)) return true;
  if (source.startsWith("/") && !source.startsWith("//") && !source.startsWith("/\\")) return true;
  if (!origin) return false;

  try {
    return new URL(source, origin).origin === origin;
  } catch {
    return false;
  }
}

export function remoteImageHost(src: string): string {
  try {
    return new URL(src.trim()).host || src.trim();
  } catch {
    return src.trim();
  }
}

export function currentOrigin(): string | null {
  return typeof window === "undefined" ? null : window.location.origin;
}

export function rememberLoadedRemoteImage(src: string): void {
  loadedRemoteSources.add(src);
}

export function shouldLoadImageSource(src: string, origin: string | null): boolean {
  return isOwnImageSource(src, origin) || loadedRemoteSources.has(src);
}

export function forgetLoadedRemoteImages(): void {
  loadedRemoteSources.clear();
}
