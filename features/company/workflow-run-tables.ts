/**
 * The tables of the workflow store (world-postgres) keyed by a run, which workspace deletion clears before the runs
 * themselves. A database test compares this list with the installed schema, so a world-postgres upgrade that adds a
 * run-keyed table fails it until the table is listed here.
 */
export const WORKFLOW_RUN_CHILD_TABLES = [
  "workflow_event_slots",
  "workflow_events",
  "workflow_hooks",
  "workflow_invocations",
  "workflow_run_delivery_leases",
  "workflow_snapshots",
  "workflow_start_hook_admissions",
  "workflow_steps",
  "workflow_stream_chunks",
  "workflow_waits",
] as const;
