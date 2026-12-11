const API_KEY_HEADER = "x-api-key";

export const UNSERVED_OAUTH_METADATA_KEYS = ["userinfo_endpoint", "jwks_uri"] as const;

export function withoutApiKey(request: Request): Request {
  if (!request.headers.has(API_KEY_HEADER)) return request;
  const headers = new Headers(request.headers);
  headers.delete(API_KEY_HEADER);
  return new Request(request.url, { method: request.method, headers });
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function withoutUnservedEndpoints(response: Response): Promise<Response> {
  if (!response.ok || !(response.headers.get("content-type") ?? "").includes("application/json")) return response;
  const body: unknown = await response.clone().json();
  if (!isJsonObject(body) || !UNSERVED_OAUTH_METADATA_KEYS.some((key) => key in body)) return response;

  const served = Object.fromEntries(
    Object.entries(body).filter(([key]) => !(UNSERVED_OAUTH_METADATA_KEYS as readonly string[]).includes(key)),
  );
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(JSON.stringify(served), { status: response.status, headers });
}

export function publicOAuthMetadata(handler: (request: Request) => Promise<Response>) {
  return async (request: Request) => withoutUnservedEndpoints(await handler(withoutApiKey(request)));
}
