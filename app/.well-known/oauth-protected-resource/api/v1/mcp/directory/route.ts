import { oAuthProtectedResourceMetadata } from "better-auth/plugins";

import { auth } from "@/features/auth/better-auth";
import { env } from "@/env";
import { mcpDirectoryResourceUrl } from "@/features/auth/mcp-resource";
import { publicOAuthMetadata } from "@/features/auth/oauth-discovery-request";

const protectedResourceMetadata = publicOAuthMetadata(oAuthProtectedResourceMetadata(auth));

export async function GET(request: Request) {
  if (env.APP_MODE === "self-hosted") return new Response(null, { status: 404 });

  const metadata = await protectedResourceMetadata(request);
  const body: Record<string, unknown> = await metadata.json();

  return new Response(JSON.stringify({ ...body, resource: mcpDirectoryResourceUrl(env.BASE_URL) }), {
    status: metadata.status,
    headers: metadata.headers,
  });
}
