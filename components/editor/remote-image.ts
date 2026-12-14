const INLINE_SOURCE = /^(?:data|blob):/i;
const STRIPPED_BY_URL_PARSER = /[\t\n\r]/g;
const TRIMMED_BY_URL_PARSER = /^[\u0000- ]+|[\u0000- ]+$/g;
const SERVER_RENDER_ORIGIN = "https://own-origin.invalid";

const loadedRemoteSources = new Set<string>();

export function isOwnImageSource(src: string, origin: string | null): boolean {
  const source = src.replace(STRIPPED_BY_URL_PARSER, "").replace(TRIMMED_BY_URL_PARSER, "");
  if (!source) return true;
  if (INLINE_SOURCE.test(source)) return true;

  const base = origin ?? SERVER_RENDER_ORIGIN;
  try {
    return new URL(source, base).origin === new URL(base).origin;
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
