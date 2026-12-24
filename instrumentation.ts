import type { Instrumentation } from "next";

import { env } from "@/env";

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
  if (process.env.NEXT_RUNTIME === "nodejs" && env.NODE_ENV === "production") {
    const { registerProcessErrors } = await import("@/core/observability/register-server-reporting");
    registerProcessErrors();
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
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportRequestError } = await import("@/core/observability/register-server-reporting");
  await reportRequestError(error, request, async (headers, path) => {
    const { requestErrorContext } = await import("@/features/auth/request-context");
    return requestErrorContext(headers, path);
  });
};
