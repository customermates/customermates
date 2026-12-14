import { getDispatchEmailPresenceSweepsInteractor } from "@/core/di";
import { cronRequestRefusal } from "@/core/api/cron-authorization";
import { env } from "@/env";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request) {
  const refused = cronRequestRefusal(req);
  if (refused) return refused;

  if (env.APP_MODE === "demo") return Response.json({ skipped: "demo-mode" });
  if (!env.UNIPILE_API_KEY) return Response.json({ skipped: "messaging-not-configured" });

  const sweeps = await getDispatchEmailPresenceSweepsInteractor().invoke();

  return Response.json({ ok: true, sweeps });
}
