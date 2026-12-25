import type { ConsoleMessage, Request } from "@playwright/test";

import { ROUTING_LOCALES } from "@/i18n/locale-registry";

const WEBKIT_IGNORED_VIEWPORT_KEY = 'Viewport argument key "interactive-widget" not recognized and ignored.';
const WEBKIT_CANCELLED_PAGE_FETCH = new RegExp(
  `^(?:Fetch API cannot load https?:)?\\/{1,2}(?:127\\.0\\.0\\.1|localhost):\\d+\\/(?:(?:${ROUTING_LOCALES.join("|")})(?:\\/[^\\s?]*)?(?:\\?\\S*)?|maps\\/v1\\/[\\w-]+\\.json) due to access control checks\\.$`,
);

const WEBKIT_CANCELLED_LOAD = "Load request cancelled";
const CHUNK_PATH = /^\/_next\/static\/chunks\/(?:[^/?#]+\/)*[\w.-]+\.js$/;
const CHUNK_LOAD_ERROR = /^ChunkLoadError: Failed to load chunk (\/_next\/static\/chunks\/[\w-]+\.js) from module \d+$/;
const WEBPACK_CHUNK_LOAD_ERROR = /^(?:ChunkLoadError: )?Loading chunk \d+ failed\.\n\((?:error|missing|timeout): (https?:\/\/[^\s]+)\)$/;

export function chunkPathname(input: string): string | undefined {
  try {
    const pathname = decodeURI(new URL(input).pathname);
    return CHUNK_PATH.test(pathname) ? pathname : undefined;
  } catch {
    return undefined;
  }
}

export function cancelledChunk(request: Pick<Request, "url" | "failure">): string | undefined {
  if (![WEBKIT_CANCELLED_LOAD, "NS_BINDING_ABORTED"].includes(request.failure()?.errorText ?? "")) return undefined;
  return chunkPathname(request.url());
}

const ABORTED_PAGE_LOAD = new Set(["Load request cancelled", "NS_BINDING_ABORTED"]);
const ABORTED_LOAD_REPORT = /^(?:TypeError: Load failed|JSHandle@object)$/;
const ABORTED_RSC_REPORT = /^Failed to fetch RSC payload for (\S+)\. Falling back to browser navigation\. (?:TypeError: Load failed|JSHandle@object)$/;
const ABORTED_FONT_REPORT = /^\[JavaScript Error: "downloadable font: download failed \(.*\): status=2152398850 source: (https?:\/\/[^\s"]+)"\]$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** WebKit and Firefox cancel the page's own fetches and chunk scripts, a route refresh too, on a navigation. */
export function isAbortedPageLoad(request: Pick<Request, "url" | "failure" | "resourceType">): boolean {
  if (!ABORTED_PAGE_LOAD.has(request.failure()?.errorText ?? "")) return false;
  if (!["fetch", "xhr", "script", "font"].includes(request.resourceType())) return false;
  return LOOPBACK_HOSTS.has(new URL(request.url()).hostname);
}

/** How far apart an unreadable `Error` report and a cancelled chunk load of the same page may be to belong together. */
export const GONE_DOCUMENT_REPORT_MS = 3000;

const DESTROYED_CONTEXT = /(?:^|: )Execution context was destroyed\b/;

/**
 * Playwright's answer when the document an argument lived in was replaced by a navigation before it could be read,
 * prefixed with the API that asked, as in `jsHandle.evaluate: Execution context was destroyed, …`.
 */
export function isDestroyedContextError(error: unknown): boolean {
  return error instanceof Error && DESTROYED_CONTEXT.test(error.message);
}

const FIREFOX_SCRIPT_LOAD_FAILED = /^\[JavaScript Warning: "Loading failed for the <script> with source “([^”]+)”\./;

/**
 * Firefox warns about each script a navigation stopped, sometimes without reporting the request as failed. The local
 * chunk it names, if any, marks a cancelled chunk load like a failed request does.
 */
export function failedChunkScript(text: string): string | undefined {
  const url = FIREFOX_SCRIPT_LOAD_FAILED.exec(text)?.[1];
  if (!url) return undefined;
  try {
    return LOOPBACK_HOSTS.has(new URL(url).hostname) ? chunkPathname(url) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Firefox logs a chunk load that a navigation cancelled as a bare error object. When the document that logged it is
 * gone before its error can be read, only the text `Error` is left: it counts as such a report when a local chunk
 * logged it and the page had a chunk load cancelled less than GONE_DOCUMENT_REPORT_MS before or after.
 */
export function isGoneDocumentLoadReport(
  diagnostic: { kind: string; text: string; source: string },
  sinceCancelledChunkMs: number | undefined,
): boolean {
  if (diagnostic.kind !== "console" || diagnostic.text !== "Error") return false;
  if (sinceCancelledChunkMs === undefined || Math.abs(sinceCancelledChunkMs) >= GONE_DOCUMENT_REPORT_MS) return false;
  try {
    return LOOPBACK_HOSTS.has(new URL(diagnostic.source).hostname) && chunkPathname(diagnostic.source) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Firefox reports a font as aborted when the page leaves the document that requested it, even if the request itself had
 * finished. `leftFonts` are the fonts such documents requested; an abort of any other font stays an error.
 */
export function isAbortedFontReport(
  diagnostic: { kind: string; text: string },
  leftFonts: ReadonlySet<string>,
): boolean {
  const font = diagnostic.kind === "console" ? ABORTED_FONT_REPORT.exec(diagnostic.text)?.[1] : undefined;
  if (!font || !leftFonts.has(font)) return false;
  const { hostname, pathname } = new URL(font);
  return LOOPBACK_HOSTS.has(hostname) && /^\/_next\/static\/media\/[\w.-]+\.woff2$/.test(pathname);
}

/** React logs such a cancelled load from the framework chunk, as WebKit's TypeError or Firefox's bare error object. */
export function isAbortedLoadReport(
  diagnostic: { kind: string; text: string; source: string },
  cancelledUrls?: ReadonlySet<string>,
): boolean {
  if (diagnostic.kind !== "console") return false;
  try {
    const source = new URL(diagnostic.source);
    if (!CHUNK_PATH.test(source.pathname)) return false;
    if (ABORTED_LOAD_REPORT.test(diagnostic.text)) return true;
    const reportedUrl = ABORTED_RSC_REPORT.exec(diagnostic.text)?.[1];
    const reported = reportedUrl ? loopbackPageUrl(reportedUrl) : null;
    if (!reported || source.origin !== reported.origin) return false;
    return [...(cancelledUrls ?? [])].some((url) => loopbackPageUrl(url)?.href === reported.href);
  } catch {
    return false;
  }
}

function loopbackPageUrl(input: string) {
  const url = new URL(input);
  if (!["http:", "https:"].includes(url.protocol) || !LOOPBACK_HOSTS.has(url.hostname)) return null;
  url.searchParams.delete("_rsc");
  return url;
}

export function chunkLoadErrorChunk(message: string): string | undefined {
  const turbopack = CHUNK_LOAD_ERROR.exec(message)?.[1];
  if (turbopack) return turbopack;
  const target = WEBPACK_CHUNK_LOAD_ERROR.exec(message)?.[1];
  if (!target) return undefined;
  try {
    const url = new URL(target);
    return LOOPBACK_HOSTS.has(url.hostname) ? chunkPathname(target) : undefined;
  } catch {
    return undefined;
  }
}

/** The image source policy only reports; Firefox and WebKit still log each image it would block as a console error. */
const REPORT_ONLY_IMAGE_SOURCE_NOTICE =
  /^(?:\[JavaScript Error: "Content-Security-Policy: \(Report-Only policy\) [^"]*\(img-src\)[^"]*"[^\]]*\]|\[Report Only\] Refused to load [^\n]*img-src[^\n]*)$/;

export function isAppConsoleError(message: Pick<ConsoleMessage, "type" | "text">): boolean {
  if (message.type() !== "error") return false;
  const text = message.text();
  return text !== WEBKIT_IGNORED_VIEWPORT_KEY && !REPORT_ONLY_IMAGE_SOURCE_NOTICE.test(text);
}

export function isBenignPageError(message: string): boolean {
  return (
    message === "ResizeObserver loop completed with undelivered notifications." ||
    WEBKIT_CANCELLED_PAGE_FETCH.test(message)
  );
}
