import type { CaptureContext } from "./capture-context";

import { safeErrorPath, safeIdentifier, scrubErrorText } from "./error-text";
import { reportSubject, type ReportSubject } from "./report-subject";

export type ErrorReport = ReportSubject & {
  kind: "application-error";
  id: string;
  buildId: string;
  release?: string;
  timestamp: number;
  level: "error" | "warning" | "info";
  source: "browser" | "server";
  name: string;
  message: string;
  path?: string;
  digest?: string;
  tags?: Record<string, string>;
  causes?: { name: string; message: string; frames: ErrorReport["frames"] }[];
  frames: { file: string; function?: string; line?: number; column?: number }[];
};

function frameCoordinate(value: number | undefined, minimum: number): number | undefined {
  return value !== undefined && Number.isSafeInteger(value) && value >= minimum ? value : undefined;
}

export function errorFrames(stack: unknown): ErrorReport["frames"] {
  if (typeof stack !== "string") return [];
  return stack
    .slice(0, 40_000)
    .split("\n")
    .flatMap((line) => {
      const frame = line.match(/^\s*(?:at\s+(?:(.*?)\s+\()?|(.*?)@)(.+?):(\d+):(\d+)\)?\s*$/);
      if (!frame) return [];
      return [
        {
          file: scrubErrorText(frame[3], 1000),
          function: frame[1] || frame[2] ? scrubErrorText(frame[1] || frame[2], 200) : undefined,
          line: frameCoordinate(Number(frame[4]), 1),
          column: frameCoordinate(Number(frame[5]), 0),
        },
      ];
    })
    .slice(0, 30)
    .reverse();
}

function exceptionDetails(error: unknown) {
  const value =
    error && typeof error === "object" ? (error as { name?: unknown; message?: unknown; stack?: unknown }) : {};
  return {
    name: scrubErrorText(typeof value.name === "string" ? value.name : "Error", 100),
    message: scrubErrorText(
      typeof value.message === "string"
        ? value.message
        : typeof error === "object"
          ? "Unexpected application error"
          : error,
    ),
    frames: errorFrames(value.stack),
  };
}

export function errorReport(
  error: unknown,
  source: ErrorReport["source"],
  context: CaptureContext = {},
): ErrorReport | null {
  const exception = exceptionDetails(error);
  const buildId = safeIdentifier(process.env.NEXT_PUBLIC_ERROR_REPORTING_BUILD_ID);
  if (!buildId) return null;
  const tags: Record<string, string> = {};
  for (const [key, value] of Object.entries(context.tags ?? {}).slice(0, 20))
    if (value !== undefined && /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key)) tags[key] = scrubErrorText(value, 200);

  const causes: NonNullable<ErrorReport["causes"]> = [];
  const seen = new Set([error]);
  let cause = error;
  for (let index = 0; index < 3; index++) {
    cause = cause && typeof cause === "object" ? (cause as { cause?: unknown }).cause : undefined;
    if (!cause || seen.has(cause)) break;
    seen.add(cause);
    const detail = exceptionDetails(cause);
    causes.push({ ...detail, frames: detail.frames.slice(-3) });
  }

  return {
    kind: "application-error",
    id:
      typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    buildId,
    release: /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(process.env.NEXT_PUBLIC_ERROR_REPORTING_RELEASE ?? "")
      ? process.env.NEXT_PUBLIC_ERROR_REPORTING_RELEASE
      : undefined,
    timestamp: Date.now() / 1000,
    level: context.level ?? "error",
    source,
    name: exception.name,
    message: exception.message,
    path: safeErrorPath(context.path),
    digest: safeIdentifier(context.digest ?? context.tags?.digest),
    ...reportSubject(context, source),
    frames: (context.frames ?? exception.frames).slice(-20).map((frame) => ({
      ...frame,
      file: scrubErrorText(frame.file, 800),
      function: frame.function ? scrubErrorText(frame.function, 100) : undefined,
      line: frameCoordinate(frame.line, 1),
      column: frameCoordinate(frame.column, 0),
    })),
    tags: Object.keys(tags).length ? tags : undefined,
    causes: causes.length ? causes : undefined,
  };
}
