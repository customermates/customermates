import { createHash, timingSafeEqual } from "node:crypto";

import { env } from "@/env";

function digest(value: string): Uint8Array {
  return new Uint8Array(createHash("sha256").update(value).digest());
}

export function cronRequestRefusal(request: Request): Response | null {
  const secret = env.CRON_SECRET;
  const presented = request.headers.get("authorization") ?? "";
  if (secret && timingSafeEqual(digest(presented), digest(`Bearer ${secret}`))) return null;

  return new Response("Unauthorized", { status: 401 });
}
