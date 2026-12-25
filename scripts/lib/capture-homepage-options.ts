import { DEFAULT_CAPTURE_BASE_URL, isLoopbackBaseUrl, valueAfter, workerCount } from "./capture-solutions-options";

export type CaptureHomepageOptions = {
  allowDirty: boolean;
  baseUrl: string;
  // asset locales to capture; every one when empty
  locales: string[];
  // names of the stills to capture; every one when empty
  only: string[];
  // commit of an exported copy; read from Git when empty
  revision: string;
  // captures taken at the same time
  workers: number;
};

export function parseCaptureHomepageArgs(args: readonly string[]): CaptureHomepageOptions {
  const options: CaptureHomepageOptions = {
    allowDirty: false,
    baseUrl: DEFAULT_CAPTURE_BASE_URL,
    locales: [],
    only: [],
    revision: "",
    workers: 1,
  };

  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--allow-dirty") options.allowDirty = true;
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
