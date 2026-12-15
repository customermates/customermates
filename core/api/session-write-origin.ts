import { NextResponse } from "next/server";

export const CROSS_ORIGIN_SESSION_WRITE_MESSAGE =
  "A request that is authenticated by the session cookie must come from the application itself";

export const SESSION_WRITE_CONTENT_TYPE_MESSAGE =
  "A request that is authenticated by the session cookie must send its body as application/json";

const SESSION_WRITE_PATH = /^\/api\/(?:w\/[^/]+\/)?(?:v1|agent)\//u;

const READ_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

type SessionWriteRequest = { method: string; headers: Pick<Headers, "get" | "has"> };

function authenticatedBySessionOnly(headers: SessionWriteRequest["headers"]): boolean {
  if (!(headers.get("cookie") ?? "").includes("app.session_token=")) return false;
  return !headers.has("x-api-key") && !/^bearer /iu.test(headers.get("authorization") ?? "");
}

export function sessionWriteRefusal(
  request: SessionWriteRequest,
  pathname: string,
  applicationOrigin: string,
): NextResponse | null {
  if (READ_METHODS.has(request.method) || !SESSION_WRITE_PATH.test(pathname)) return null;
  if (!authenticatedBySessionOnly(request.headers)) return null;

  const origin = request.headers.get("origin");
  if (origin && origin !== applicationOrigin)
    return NextResponse.json(CROSS_ORIGIN_SESSION_WRITE_MESSAGE, { status: 403 });

  if (request.method !== "POST") return null;
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  return contentType === "application/json"
    ? null
    : NextResponse.json(SESSION_WRITE_CONTENT_TYPE_MESSAGE, { status: 415 });
}
