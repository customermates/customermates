import type { Instrumentation } from "next";

import { env } from "@/env";
import { errorReportingEnabled } from "@/core/errors/reporting-provider";

export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { productionStartRefusal } = await import("@/core/config/start-refusal");
    const refusal = productionStartRefusal({
      appMode: env.APP_MODE,
      databaseUrl: env.DATABASE_URL,
      authSecret: env.BETTER_AUTH_SECRET,
      cronSecret: env.CRON_SECRET,
    });
    if (refusal) throw new Error(`Customermates does not start: ${refusal}`);
  }
  if (process.env.NEXT_RUNTIME === "nodejs" && env.NODE_ENV === "production" && errorReportingEnabled()) {
    const reporter = await import("@/core/observability/server");
    const { installProcessErrorHandlers } = await import("@/core/observability/process-errors");
    installProcessErrorHandlers(reporter, !process.env.VERCEL);
  }
  if (process.env.NEXT_RUNTIME === "nodejs" && env.WORKFLOW_TARGET_WORLD) {
    try {
      const { getWorld, setWorld } = await import("workflow/runtime");
      const { guardWorkflowQueue, workflowQueueKey } = await import("@/core/security/workflow-queue-guard");
      const world = guardWorkflowQueue(await getWorld(), workflowQueueKey(env.BETTER_AUTH_SECRET));
      setWorld(world);
      await world.start?.();
    } catch (error) {
      console.error(
        "[instrumentation] workflow world.start() failed. Run `yarn workflow:setup` to create/migrate the workflow schema.",
        error,
      );
      if (env.NODE_ENV === "production") throw error;
    }
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request) => {
  if (!errorReportingEnabled() || request.path.startsWith("/api/observability/errors")) return;
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { captureException } = await import("@/core/observability/server");
  const { currentErrorContext } = await import("@/core/observability/error-context");
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers))
    if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
  const parent = currentErrorContext(error);
  const context = parent.user?.id
    ? parent
    : await (await import("@/features/auth/request-context")).requestErrorContext(headers, request.path);
  captureException(error, { ...context, path: request.path });
};
