import type { WorkflowTenant } from "./workflow-tenant";
import type { WorkflowId } from "./registry";

import { env } from "@/env";
import { isExpectedError } from "@/core/errors/app-errors";
import { errorReportingEnabled } from "@/core/errors/reporting-provider";

export type WorkflowFailure = { name?: string; message?: string; stack?: string; expected?: boolean };

export function toWorkflowFailure(err: unknown): WorkflowFailure {
  const e = err as WorkflowFailure;
  return { name: e?.name, message: e?.message ?? String(err), stack: e?.stack, expected: isExpectedError(err) };
}

export async function reportFailure(
  workflowName: WorkflowId,
  failure: WorkflowFailure,
  tenant?: WorkflowTenant | Pick<WorkflowTenant, "companyId">,
): Promise<void> {
  "use step";
  const error = new Error(failure.message || "Workflow failed");
  if (failure.name) error.name = failure.name;
  if (failure.stack) error.stack = failure.stack;

  if (env.NODE_ENV !== "production" || !errorReportingEnabled()) {
    console.error(`[workflow:${workflowName}]`, error);
    return;
  }

  if (failure.expected) return;

  try {
    const ErrorReporter = await import("@/core/observability/server");
    ErrorReporter.withScope((scope) => {
      scope.setContext("workflow", { workflowName });
      if (tenant) {
        if ("userId" in tenant) scope.setUser({ id: tenant.userId });
        scope.setTag("companyId", tenant.companyId);
      }
      ErrorReporter.captureException(error);
    });
  } catch (reportingError) {
    console.error(`[workflow:${workflowName}] failed to report failure to the error reporter`, reportingError);
  }
}
reportFailure.maxRetries = 0;

export async function reportWarning(workflowName: WorkflowId, message: string, tenant?: WorkflowTenant): Promise<void> {
  "use step";
  if (env.NODE_ENV !== "production" || !errorReportingEnabled()) {
    console.warn(`[workflow:${workflowName}] ${message}`);
    return;
  }

  try {
    const ErrorReporter = await import("@/core/observability/server");
    ErrorReporter.withScope((scope) => {
      scope.setContext("workflow", { workflowName });
      scope.setLevel("warning");
      if (tenant) {
        scope.setUser({ id: tenant.userId });
        scope.setTag("companyId", tenant.companyId);
      }
      ErrorReporter.captureMessage(message);
    });
  } catch (reportingError) {
    console.error(`[workflow:${workflowName}] failed to report warning to the error reporter`, reportingError);
  }
}
reportWarning.maxRetries = 0;
