import {
  getReconcileRetrievalReservationsInteractor,
  getReconcileRoutineRunsInteractor,
  getSweepDueRoutinesInteractor,
} from "@/core/di";
import { cronRequestRefusal } from "@/core/api/cron-authorization";
import { env } from "@/env";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request) {
  const refused = cronRequestRefusal(req);
  if (refused) return refused;

  if (env.APP_MODE === "demo") return Response.json({ skipped: "demo-mode" });
  if (env.APP_MODE === "self-hosted") return Response.json({ skipped: "self-hosted" });
  if (env.VERCEL_ENV === "preview") return Response.json({ skipped: "preview-environment" });

  const reconciled = await getReconcileRoutineRunsInteractor().invoke();
  const swept = await getSweepDueRoutinesInteractor().invoke();
  const retrieval = await getReconcileRetrievalReservationsInteractor().invoke();

  return Response.json({ ok: true, ...reconciled, ...swept, ...retrieval });
}
