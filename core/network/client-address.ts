import { env } from "@/env";

type HeaderSource = Pick<Headers, "get">;

export const CLIENT_ADDRESS_HEADER = "x-cm-client-address";

function forwardedAddresses(headers: HeaderSource): string[] {
  return (
    headers
      .get("x-forwarded-for")
      ?.split(",")
      .map((entry) => entry.trim())
      .filter(Boolean) ?? []
  );
}

export function clientAddress(headers: HeaderSource): string | null {
  const forwarded = forwardedAddresses(headers);
  if (env.VERCEL_ENV) {
    return (
      headers.get("x-vercel-forwarded-for")?.trim() || headers.get("x-real-ip")?.trim() || forwarded.at(-1) || null
    );
  }

  const hops = env.TRUSTED_PROXY_HOPS;
  if (hops === 0) return null;
  return forwarded.at(-hops) ?? null;
}

export function authIpAddressOptions(): { ipAddressHeaders: string[]; disableIpTracking: boolean } {
  return {
    ipAddressHeaders: [CLIENT_ADDRESS_HEADER],
    disableIpTracking: !env.VERCEL_ENV && env.TRUSTED_PROXY_HOPS === 0,
  };
}

export function withClientAddressHeader(source: Headers): Headers {
  const headers = new Headers(source);
  const address = clientAddress(source);
  headers.delete(CLIENT_ADDRESS_HEADER);
  if (address) headers.set(CLIENT_ADDRESS_HEADER, address);
  return headers;
}

export function withClientAddress(request: Request): Request {
  return new Request(request, { headers: withClientAddressHeader(request.headers) });
}
