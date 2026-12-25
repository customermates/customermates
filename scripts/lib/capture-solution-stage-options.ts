import { DEFAULT_CAPTURE_BASE_URL, isLoopbackBaseUrl, valueAfter, workerCount } from "./capture-solutions-options";

export type CaptureSolutionStageMode = "capture" | "check" | "list" | "routes";

export type CaptureSolutionStageOptions = {
  allowDirty: boolean;
  baseUrl: string;
  // data locales to capture; every published one when empty
  locales: string[];
  mode: CaptureSolutionStageMode;
  only: string[];
  phone: boolean;
  requireAll: boolean;
  // commit of an exported copy; read from Git when empty
  revision: string;
  withMain: boolean;
  // captures taken at the same time
  workers: number;
};

export function parseCaptureSolutionStageArgs(args: readonly string[]): CaptureSolutionStageOptions {
  const options: CaptureSolutionStageOptions = {
    allowDirty: false,
    baseUrl: DEFAULT_CAPTURE_BASE_URL,
    locales: [],
    mode: "capture",
    only: [],
    phone: false,
    requireAll: false,
    revision: "",
    withMain: false,
    workers: 1,
  };

  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--check") options.mode = "check";
    else if (arg === "--list") options.mode = "list";
    else if (arg === "--routes") options.mode = "routes";
    else if (arg === "--require-all") options.requireAll = true;
    else if (arg === "--allow-dirty") options.allowDirty = true;
    else if (arg === "--with-main") options.withMain = true;
    else if (arg === "--phone") options.phone = true;
    else if (arg === "--base-url") options.baseUrl = valueAfter(args, index++, arg).replace(/\/+$/u, "");
    else if (arg === "--only") options.only = valueAfter(args, index++, arg).split(",").filter(Boolean);
    else if (arg === "--locales") options.locales = valueAfter(args, index++, arg).split(",").filter(Boolean);
    else if (arg === "--revision") options.revision = valueAfter(args, index++, arg);
    else if (arg === "--workers") options.workers = workerCount(valueAfter(args, index++, arg));
    else throw new Error(`Unknown argument ${arg}`);
  }

  if (!isLoopbackBaseUrl(options.baseUrl))
    throw new Error(`--base-url must point at a local demo instance, got ${options.baseUrl}`);

  return options;
}
