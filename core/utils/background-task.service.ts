import { getRun, resumeHook, start } from "workflow/api";
import { HookNotFoundError } from "workflow/errors";

import type { WorkflowId, WorkflowPayload } from "@/workflows/registry";
import type { WorkflowTenant } from "@/workflows/workflow-tenant";

import { tenantStorage } from "@/core/decorators/tenant-context";
import { transactionStorage } from "@/core/decorators/transaction-context";
import { WORKFLOW_REGISTRY } from "@/workflows/registry";

const VERCEL_WORKFLOW_REGION = "fra1";

function currentTenant(): WorkflowTenant | undefined {
  const user = tenantStorage.getStore()?.user;

  return user ? { userId: user.id, companyId: user.companyId } : undefined;
}

export class BackgroundTaskService {
  async dispatch<TId extends WorkflowId>(id: TId, payload: WorkflowPayload<TId>): Promise<void> {
    const run = async () => {
      await this.startWorkflow(id, payload);
    };

    const store = transactionStorage.getStore();
    if (store) {
      store.afterCommit.push(run);
      return;
    }

    await run();
  }

  async dispatchTracked<TId extends WorkflowId>(id: TId, payload: WorkflowPayload<TId>): Promise<string> {
    return this.startWorkflow(id, payload);
  }

  async isWorkflowTerminal(externalRunId: string): Promise<boolean> {
    const status = await getRun(externalRunId).status;
    return status === "completed" || status === "failed" || status === "cancelled";
  }

  async firstStartedAt(id: WorkflowId): Promise<Date | null> {
    const { getWorld } = await import("workflow/runtime");
    const { workflowId } = WORKFLOW_REGISTRY[id] as unknown as { workflowId: string };
    const world = await getWorld();
    const { data } = await world.runs.list({
      workflowName: workflowId,
      pagination: { limit: 1, sortOrder: "asc" },
      resolveData: "none",
    });
    return data[0]?.createdAt ?? null;
  }

  async resume(token: string, payload: Record<string, unknown>): Promise<boolean> {
    try {
      await resumeHook(token, payload);
      return true;
    } catch (error) {
      if (HookNotFoundError.is(error)) return false;
      throw error;
    }
  }

  private async startWorkflow<TId extends WorkflowId>(id: TId, payload: WorkflowPayload<TId>): Promise<string> {
    const tenant = currentTenant();
    const stamped = tenant ? { ...payload, tenant } : payload;
    const workflow = WORKFLOW_REGISTRY[id] as (payload: unknown) => Promise<unknown>;
    const run = await start(workflow, [stamped], { region: VERCEL_WORKFLOW_REGION });

    return run.runId;
  }
}
