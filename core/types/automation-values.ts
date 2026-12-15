export const AGENT_RUNTIMES = ["mate", "ownKey", "runner"] as const;

export const AUTOMATION_LIST_KINDS = ["rule", "routine"] as const;

export const AUTOMATION_RUNS_ON = ["free", ...AGENT_RUNTIMES] as const;

export const AUTOMATION_LIST_STATUSES = ["active", "paused"] as const;
