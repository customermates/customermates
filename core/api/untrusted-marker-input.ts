import { NextResponse } from "next/server";

import { CustomErrorCode } from "@/core/validation/validation.types";
import { MARKER_IN_INPUT_MESSAGE, markerTokenPath } from "@/features/mcp-tools/untrusted-markers";

const API_ROUTE = /^\/api\/(?:w\/[^/]+\/)?v1\/(.+)$/u;

const READ_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

const ROUTES_WITH_OWN_MARKER_HANDLING = [/^mcp(?:\/|$)/u, /^runner(?:\/|$)/u, /^records\/import\/?$/u];

const BINARY_CONTENT_TYPE = /^(?:multipart\/|image\/|audio\/|video\/|application\/(?:octet-stream|pdf|zip)\b)/u;

type BodyRequest = Pick<Request, "method" | "headers" | "clone">;

export async function markerInputRefusal(request: BodyRequest, pathname: string): Promise<NextResponse | null> {
  if (READ_METHODS.has(request.method)) return null;
  const route = API_ROUTE.exec(pathname)?.[1];
  if (!route || ROUTES_WITH_OWN_MARKER_HANDLING.some((pattern) => pattern.test(route))) return null;
  const contentType = (request.headers.get("content-type") ?? "").trim().toLowerCase();
  if (BINARY_CONTENT_TYPE.test(contentType)) return null;

  let body: unknown;
  try {
    body = JSON.parse(await request.clone().text());
  } catch {
    return null;
  }
  const path = markerTokenPath(body);
  if (!path) return null;
  return NextResponse.json(
    {
      error: {
        kind: "validation",
        issues: [
          {
            code: "custom",
            path,
            message: MARKER_IN_INPUT_MESSAGE,
            customCode: CustomErrorCode.untrustedMarkerInInput,
          },
        ],
      },
    },
    { status: 400 },
  );
}
