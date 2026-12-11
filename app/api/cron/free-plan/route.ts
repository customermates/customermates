import { getSyncFreePlanPausesInteractor } from "@/core/di";
import { cronRequestRefusal } from "@/core/api/cron-authorization";
import { env } from "@/env";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request) {
  const refused = cronRequestRefusal(req);
  if (refused) return refused;

  if (env.APP_MODE !== "cloud") return Response.json({ skipped: env.APP_MODE });
  if (env.VERCEL_ENV === "preview") return Response.json({ skipped: "preview-environment" });

  const companyId = new URL(req.url).searchParams.get("companyId");
  const result = await getSyncFreePlanPausesInteractor().invoke({ companyIds: companyId ? [companyId] : undefined });

  return Response.json({ ok: true, ...result });
}
