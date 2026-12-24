"use server";

import type { GetAgentJobData, GetAgentJobsData } from "@/features/agent-jobs/agent-job.schema";

import { getGetAgentJobInteractor, getGetAgentJobsInteractor } from "@/core/di";
import { serializeTypedResult } from "@/core/utils/action-result";

export async function getAgentJobsAction(data: GetAgentJobsData) {
  return serializeTypedResult(getGetAgentJobsInteractor().invoke(data));
}

export async function getAgentJobAction(data: GetAgentJobData) {
  return serializeTypedResult(getGetAgentJobInteractor().invoke(data));
}
