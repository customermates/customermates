export type BeginScheduledJobsWorkflowPayload = { startedAt: string };

export async function beginScheduledJobs(payload: BeginScheduledJobsWorkflowPayload): Promise<string> {
  "use workflow";
  return Promise.resolve(payload.startedAt);
}
