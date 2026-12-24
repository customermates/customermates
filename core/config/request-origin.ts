export type Environment = Readonly<Record<string, string | undefined>>;

const VERCEL_DOMAIN = ".vercel.app";
const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isVercelDeployment(source: Environment): boolean {
  return source.VERCEL === "1" || Boolean(source.VERCEL_ENV?.trim());
}

export function resolveStrictBoolean(name: string, value: string | undefined): boolean {
  const normalized = value?.trim();
  if (!normalized) return false;
  if (normalized === "true") return true;
  if (normalized === "false") return false;

  throw new Error(`${name} must be configured as "true" or "false"`);
}

export function normalizeBaseUrl(rawValue: string, variableName = "BASE_URL"): string {
  let url: URL;

  try {
    url = new URL(rawValue.trim());
  } catch {
    throw new Error(`${variableName} must be a valid absolute URL`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`${variableName} must use http or https`);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error(`${variableName} must be an origin without credentials, a path, query parameters, or a fragment`);

  return url.origin;
}

export function normalizeVercelHostname(rawValue: string | undefined, variableName: string): string | undefined {
  const value = rawValue?.trim();
  if (!value) return undefined;
  if (value.includes("://")) throw new Error(`${variableName} must be a hostname without a protocol`);

  const url = new URL(normalizeBaseUrl(`https://${value}`, variableName));
  if (url.port || !url.hostname.endsWith(VERCEL_DOMAIN))
    throw new Error(`${variableName} must be a vercel.app hostname without a port`);

  return url.hostname;
}

export function addDomain(hosts: Set<string>, rawValue: string | null | undefined): void {
  const value = rawValue?.trim();
  if (!value) return;

  const origin = normalizeBaseUrl(value.includes("://") ? value : `https://${value}`, "domain");
  const { hostname, port } = new URL(origin);
  hosts.add(port ? `${hostname}:${port}` : hostname);
  if (!port && !LOOPBACK_HOSTNAMES.has(hostname)) hosts.add(`*.${hostname}`);
}

export function matchesHostPattern(host: string, pattern: string): boolean {
  const labels = host.toLowerCase().split(".");
  const expected = pattern.toLowerCase().split(".");

  return (
    labels.length === expected.length &&
    expected.every((label, index) => (label === "*" ? labels[index] !== "" : label === labels[index]))
  );
}

export function fullyQualifiedHostAliases(hosts: readonly string[]): string[] {
  return hosts.flatMap((host) => {
    const { hostname, port } = new URL(`http://${host}`);
    if (host.includes("*") || hostname.endsWith(".") || !/[a-z]/i.test(hostname) || !hostname.includes(".")) return [];
    return [`${hostname}.${port ? `:${port}` : ""}`];
  });
}

export function resolveRequestOrigin(requestUrl: string, allowedHosts: readonly string[], fallback: string): string {
  const fallbackOrigin = normalizeBaseUrl(fallback);

  try {
    const request = new URL(requestUrl);
    if (request.protocol !== "http:" && request.protocol !== "https:") return fallbackOrigin;
    if (!allowedHosts.some((pattern) => matchesHostPattern(request.host, pattern))) return fallbackOrigin;

    const usesFallbackProtocol = request.protocol === new URL(fallbackOrigin).protocol;
    if (!usesFallbackProtocol && !LOOPBACK_HOSTNAMES.has(request.hostname)) return fallbackOrigin;

    return request.origin;
  } catch {
    return fallbackOrigin;
  }
}
