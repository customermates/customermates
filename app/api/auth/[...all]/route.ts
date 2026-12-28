import { toNextJsHandler } from "better-auth/next-js";

import { env } from "@/env";
import { DEMO_MODE_MESSAGE } from "@/core/errors/app-errors";
import { withClientAddress } from "@/core/network/client-address";
import { auth } from "@/features/auth/better-auth";

const DEMO_AUTH_PATHS = new Set([
  "/api/auth/error",
  "/api/auth/get-session",
  "/api/auth/mcp/authorize",
  "/api/auth/mcp/register",
  "/api/auth/mcp/token",
]);

export const { GET, POST } = toNextJsHandler(async (request: Request) => {
  if (env.APP_MODE === "demo" && !DEMO_AUTH_PATHS.has(new URL(request.url).pathname))
    return Response.json({ message: DEMO_MODE_MESSAGE }, { status: 403 });

  return auth.handler(await withClientAddress(request));
});
