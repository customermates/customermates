const HEX_TOKEN = /^[0-9a-f-]{32,}$/i;
const MIXED_TOKEN = /^(?=.*[0-9])(?=.*[A-Z])[A-Za-z0-9_-]{20,}$/;

function looksLikeToken(segment: string): boolean {
  return HEX_TOKEN.test(segment) || MIXED_TOKEN.test(segment);
}

export function redactAnalyticsUrl(url: string, keptParams?: (search: string) => [string, string][]): string {
  try {
    const parsed = new URL(url);
    parsed.pathname = parsed.pathname
      .split("/")
      .map((segment) => (looksLikeToken(segment) ? "token" : segment))
      .join("/");
    parsed.search = new URLSearchParams(keptParams?.(parsed.search)).toString();
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url.split(/[?#]/)[0] ?? url;
  }
}
