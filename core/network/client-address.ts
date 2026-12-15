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

export function withClientAddressHeader(source: Pick<Headers, "get" | "forEach">): Headers {
  const headers = new Headers();
  source.forEach((value, name) => headers.append(name, value));
  const address = clientAddress(source);
  headers.delete(CLIENT_ADDRESS_HEADER);
  if (address) headers.set(CLIENT_ADDRESS_HEADER, address);
  return headers;
}

type IncomingRequest = Pick<Request, "url" | "method" | "headers" | "arrayBuffer">;

export async function withClientAddress(request: IncomingRequest): Promise<Request> {
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return new Request(request.url, {
    method: request.method,
    headers: withClientAddressHeader(request.headers),
    body: hasBody ? new Uint8Array(await request.arrayBuffer()) : undefined,
  });
}
