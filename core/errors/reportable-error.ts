import { isExpectedError } from "./app-errors";
import { isClientTransportError } from "./client-transport-error";
import { isDeploymentSkewError } from "./deployment-skew";
import { errorDigest } from "./error-digest";
import { isWorkspaceChangedError } from "./workspace-changed";

const NEXT_CONTROL_FLOW_DIGEST = /^(NEXT_HTTP_ERROR_FALLBACK;|NEXT_REDIRECT|NEXT_NOT_FOUND)/;

const UNFINISHED_SUSPENSE_BOUNDARY =
  /^(Minified React error #419;|The server could not finish this Suspense boundary, likely due to an error during server rendering\.)/;

// Next refuses a Server Action POST whose Origin is not the host it was sent to, logs both hosts itself and throws
// this; it also answers a multipart post with an unknown action this way. A visitor of our own pages posts to the
// host that served them, so in production it comes from scanners and replayed requests. A host misconfiguration (a
// proxy that drops x-forwarded-host) fails every action the same way and shows only as Next's own log line.
const REFUSED_CROSS_ORIGIN_ACTION = "Invalid Server Actions request.";

export function isReportableError(error: unknown): boolean {
  if (
    isExpectedError(error) ||
    isWorkspaceChangedError(error) ||
    isClientTransportError(error) ||
    isDeploymentSkewError(error) ||
    NEXT_CONTROL_FLOW_DIGEST.test(errorDigest(error) ?? "")
  )
    return false;
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : undefined;
  if (message?.startsWith("ResizeObserver loop") || message === REFUSED_CROSS_ORIGIN_ACTION) return false;
  if (message && UNFINISHED_SUSPENSE_BOUNDARY.test(message) && !errorDigest(error)) return false;
  const stack = error instanceof Error ? error.stack : undefined;
  return !stack?.includes("ext:core/");
}
