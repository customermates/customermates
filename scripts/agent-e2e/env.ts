import { isAbsolute, resolve } from "node:path";

import { requireSingleLocalDatabase } from "../local-database-safety";

export const DEFAULT_CAP_USD = 0.3;
const DEFAULT_PORT = 4000;
export const WORKFLOW_DATA_DIR = ".next/agent-e2e-workflow-data";

export const AGENT_E2E_SUITES = ["core", "workflows", "all"] as const;
export type AgentE2eSuite = (typeof AGENT_E2E_SUITES)[number];

export type AgentE2eFlags = {
  capUsd: number;
  port: number;
  build: boolean;
  cases: string[] | null;
  suite: AgentE2eSuite;
  advanced: boolean;
  expectFallback: boolean;
  budgetFile: string | null;
  repliesFile: string | null;
};

type AgentE2eEnvironment = {
  appUrl: string;
  databaseUrl: string;
  workflowDataDir: string;
};

const USAGE =
  "Use --cap <usd>, --port <port>, --cases <ids>, --suite <core|workflows|all>, --advanced, --expect-fallback, --budget-file <path>, --replies-file <path> or --skip-build.";

export function parseAgentE2eFlags(argv: readonly string[]): AgentE2eFlags {
  const flags: AgentE2eFlags = {
    capUsd: DEFAULT_CAP_USD,
    port: DEFAULT_PORT,
    build: true,
    cases: null,
    suite: "core",
    advanced: false,
    expectFallback: false,
    budgetFile: null,
    repliesFile: null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const value = argv[index + 1];
    if (token === "--skip-build") flags.build = false;
    else if (token === "--advanced") flags.advanced = true;
    else if (token === "--expect-fallback") flags.expectFallback = true;
    else if (token === "--cap") {
      const cap = Number(value);
      if (!value || !Number.isFinite(cap) || cap <= 0 || cap > 5)
        throw new Error("--cap must be a USD amount above 0 and at most 5.");
      flags.capUsd = cap;
      index += 1;
    } else if (token === "--port") {
      const port = Number(value);
      if (!Number.isInteger(port) || port < 1024 || port > 65_535) throw new Error("--port must be a free TCP port.");
      flags.port = port;
      index += 1;
    } else if (token === "--cases") {
      if (!value) throw new Error("--cases needs a comma-separated list of case ids.");
      flags.cases = value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);
      index += 1;
    } else if (token === "--suite") {
      if (!AGENT_E2E_SUITES.includes(value as AgentE2eSuite))
        throw new Error(`--suite must be one of ${AGENT_E2E_SUITES.join(", ")}.`);
      flags.suite = value as AgentE2eSuite;
      index += 1;
    } else if (token === "--budget-file") {
      if (!value || !isAbsolute(value)) throw new Error("--budget-file needs the absolute path of the budget file.");
      flags.budgetFile = value;
      index += 1;
    } else if (token === "--replies-file") {
      if (!value || !isAbsolute(value)) throw new Error("--replies-file needs the absolute path of the file to write.");
      flags.repliesFile = value;
      index += 1;
    } else throw new Error(`Unknown flag ${token}. ${USAGE}`);
  }
  if (flags.expectFallback && !flags.advanced)
    throw new Error("--expect-fallback needs --advanced: only an advanced turn can fall back.");
  return flags;
}

export function requireAgentE2eEnvironment(
  flags: AgentE2eFlags,
  environment: Record<string, string | undefined> = process.env,
  cwd = process.cwd(),
): AgentE2eEnvironment {
  const databaseUrl = requireSingleLocalDatabase(environment);
  const gatewayApiKey = environment.AI_GATEWAY_API_KEY?.trim() ?? "";
  if (!gatewayApiKey || gatewayApiKey === "XXX")
    throw new Error("AI_GATEWAY_API_KEY is missing: run the command through the encrypted credential store (cm-env).");
  if (!environment.BETTER_AUTH_SECRET?.trim()) throw new Error("BETTER_AUTH_SECRET must be configured to sign in.");
  if (environment.NEXT_PUBLIC_ERROR_REPORTING_PROVIDER !== "off")
    throw new Error("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER must be off for the local agent harness.");
  const workflowDataDir = resolve(cwd, WORKFLOW_DATA_DIR);
  if (!isAbsolute(workflowDataDir)) throw new Error("The workflow data directory must resolve to an absolute path.");
  return { appUrl: `http://localhost:${flags.port}`, databaseUrl, workflowDataDir };
}

export function workflowWorldEnvironment(appUrl: string, workflowDataDir: string) {
  return {
    WORKFLOW_TARGET_WORLD: "local",
    WORKFLOW_LOCAL_DATA_DIR: workflowDataDir,
    WORKFLOW_LOCAL_BASE_URL: appUrl,
  };
}

export function serverEnvironment(args: {
  appUrl: string;
  port: number;
  workflowDataDir: string;
  monthlySpendCapMicrocents: bigint;
  advanced?: boolean;
  environment?: Record<string, string | undefined>;
}): Record<string, string | undefined> {
  return {
    ...(args.environment ?? process.env),
    ...workflowWorldEnvironment(args.appUrl, args.workflowDataDir),
    NODE_ENV: "production",
    PORT: String(args.port),
    BASE_URL: args.appUrl,
    APP_MODE: "cloud",
    AGENT_CHAT_DISABLED: "",
    AGENT_ADVANCED_CHAT_ENABLED: args.advanced ? "true" : "",
    UNIPILE_API_KEY: "",
    NEXT_PUBLIC_ERROR_REPORTING_PROVIDER: "off",
    HOSTED_AI_OPERATOR_CONTROLS_ENABLED: "true",
    HOSTED_AI_PROVIDER_WORK_PAUSED: "false",
    HOSTED_AI_MONTHLY_SPEND_CAP_MICROCENTS: args.monthlySpendCapMicrocents.toString(),
  };
}
