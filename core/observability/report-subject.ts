import type { CaptureContext } from "./capture-context";

import { safeIdentifier, scrubErrorText } from "./error-text";

export type ReportSubject = {
  workflowName?: string;
  tenant?: { userId?: string; companyId?: string };
};

export function reportSubject(context: CaptureContext, source: "browser" | "server"): ReportSubject {
  const workflow = context.contexts?.workflow;
  const userId = safeIdentifier(context.user?.id);
  const companyId = safeIdentifier(context.tags?.companyId);

  return {
    workflowName: typeof workflow?.workflowName === "string" ? scrubErrorText(workflow.workflowName, 100) : undefined,
    tenant: source === "server" && (userId || companyId) ? { userId, companyId } : undefined,
  };
}
