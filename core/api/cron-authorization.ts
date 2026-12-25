import { constantTimeEqual } from "@/core/security/constant-time-equal";
import { env } from "@/env";

export function cronRequestRefusal(request: Request): Response | null {
  const secret = env.CRON_SECRET;
  const presented = request.headers.get("authorization") ?? "";
  if (secret && constantTimeEqual(presented, `Bearer ${secret}`)) return null;

  return new Response("Unauthorized", { status: 401 });
}
