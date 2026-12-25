import { describe, expect, it } from "vitest";

import {
  GONE_DOCUMENT_REPORT_MS,
  chunkLoadErrorChunk,
  isAbortedFontReport,
  isAbortedLoadReport,
  isAppConsoleError,
  isBenignPageError,
  isDestroyedContextError,
  isGoneDocumentLoadReport,
  cancelledChunk,
  failedChunkScript,
} from "../browser-noise";

import { ROUTING_LOCALES } from "@/i18n/locale-registry";

const message = (type: string, text: string) => ({ type: () => type, text: () => text }) as Parameters<typeof isAppConsoleError>[0];

describe("browser engine noise filters", () => {
  it("matches Firefox's font-abort report only to a local Next font of a document the page has left", () => {
    const font = "http://127.0.0.1:4464/_next/static/media/a865edea076e0166.woff2";
    const diagnostic = { kind: "console", source: "", text: `[JavaScript Error: "downloadable font: download failed (font-family: "mono"): status=2152398850 source: ${font}"]` };
    expect(isAbortedFontReport(diagnostic, new Set([font]))).toBe(true);
    expect(isAbortedFontReport(diagnostic, new Set())).toBe(false);
    expect(isAbortedFontReport(diagnostic, new Set([`${font}?other`]))).toBe(false);
    expect(isAbortedFontReport({ ...diagnostic, kind: "pageerror" }, new Set([font]))).toBe(false);
    expect(isAbortedFontReport({ ...diagnostic, text: diagnostic.text.replace("2152398850", "404") }, new Set([font]))).toBe(false);
    const external = font.replace("http://127.0.0.1:4464", "https://external.test");
    expect(isAbortedFontReport({ ...diagnostic, text: diagnostic.text.replace(font, external) }, new Set([external]))).toBe(false);
  });

  it("recognizes Webpack chunk reports without hiding unrelated files or external hosts", () => {
    const path = "/_next/static/chunks/6370.eb93cf4084b8f84d.js";
    expect(chunkLoadErrorChunk(`Loading chunk 6370 failed.\n(error: http://127.0.0.1:4464${path})`)).toBe(path);
    expect(chunkLoadErrorChunk(`ChunkLoadError: Loading chunk 6370 failed.\n(error: http://127.0.0.1:4464${path})`)).toBe(path);
    expect(chunkLoadErrorChunk(`Loading chunk 6370 failed.\n(error: https://external.test${path})`)).toBeUndefined();
    expect(chunkLoadErrorChunk("Error")).toBeUndefined();
    expect(chunkLoadErrorChunk("Loading chunk 6370 failed.\n(error: http://[invalid)")).toBeUndefined();
    expect(chunkLoadErrorChunk("Loading chunk 6370 failed.\n(error: http://127.0.0.1:4464/api/v1/records/query)")).toBeUndefined();
    const nested = "/_next/static/chunks/app/[locale]/(protected)/w/[workspace]/layout-aabbcc.js";
    expect(chunkLoadErrorChunk(`Loading chunk 9492 failed.\n(error: http://127.0.0.1:4464${nested})`)).toBe(nested);
    expect(cancelledChunk({
      url: () => `http://127.0.0.1:4464${nested.replaceAll("[", "%5B").replaceAll("]", "%5D")}`,
      failure: () => ({ errorText: "NS_BINDING_ABORTED" }),
    })).toBe(nested);
    expect(cancelledChunk({
      url: () => `http://127.0.0.1:4464${path}`,
      failure: () => ({ errorText: "NS_BINDING_ABORTED" }),
    })).toBe(path);
    expect(cancelledChunk({
      url: () => `http://127.0.0.1:4464${path}`,
      failure: () => ({ errorText: "net::ERR_CONNECTION_REFUSED" }),
    })).toBeUndefined();
  });

  it("matches an RSC cancellation only to its exact loopback URL and framework origin", () => {
    const base = "http://127.0.0.1:4464";
    const diagnostic = {
      kind: "console",
      text: `Failed to fetch RSC payload for ${base}/en/auth/pending?view=one. Falling back to browser navigation. TypeError: Load failed`,
      source: `${base}/_next/static/chunks/runtime.js`,
    };
    const cancelled = new Set([`${base}/en/auth/pending?view=one&_rsc=abc`]);
    expect(isAbortedLoadReport(diagnostic, cancelled)).toBe(true);
    expect(isAbortedLoadReport(diagnostic)).toBe(false);
    expect(isAbortedLoadReport(diagnostic, new Set([`${base}/en/auth/pending?view=two&_rsc=abc`]))).toBe(false);
    expect(isAbortedLoadReport({ ...diagnostic, kind: "pageerror" }, cancelled)).toBe(false);
    expect(isAbortedLoadReport({ ...diagnostic, source: `${base}/en/auth/pending` }, cancelled)).toBe(false);
    expect(isAbortedLoadReport({ ...diagnostic, source: "http://127.0.0.1:9999/_next/static/chunks/runtime.js" }, cancelled)).toBe(false);
    expect(isAbortedLoadReport({ ...diagnostic, source: "https://example.test/_next/static/chunks/runtime.js" }, cancelled)).toBe(false);
    expect(isAbortedLoadReport({ ...diagnostic, text: diagnostic.text.replaceAll(base, "https://example.test") }, new Set(["https://example.test/en/auth/pending?view=one&_rsc=abc"]))).toBe(false);
    expect(isAbortedLoadReport({ ...diagnostic, text: diagnostic.text.replace("TypeError: Load failed", "Error: HTTP 500") }, cancelled)).toBe(false);
  });

  it("matches Firefox's RSC cancellation, logged with a bare error object, only to its exact loopback URL", () => {
    const base = "http://127.0.0.1:4464";
    const diagnostic = {
      kind: "console",
      text: `Failed to fetch RSC payload for ${base}/en/auth/pending. Falling back to browser navigation. JSHandle@object`,
      source: `${base}/_next/static/chunks/runtime.js`,
    };
    expect(isAbortedLoadReport(diagnostic, new Set([`${base}/en/auth/pending?_rsc=abc`]))).toBe(true);
    expect(isAbortedLoadReport(diagnostic)).toBe(false);
    expect(isAbortedLoadReport(diagnostic, new Set([`${base}/en/dashboard?_rsc=abc`]))).toBe(false);
    expect(isAbortedLoadReport({ ...diagnostic, text: `${diagnostic.text} JSHandle@object` }, new Set([`${base}/en/auth/pending?_rsc=abc`]))).toBe(false);
  });

  it("matches Firefox's unreadable cancelled-load report only from a local chunk close to a cancelled chunk load", () => {
    const base = "http://127.0.0.1:4464";
    const diagnostic = { kind: "console", text: "Error", source: `${base}/_next/static/chunks/47517-db475cac44b7dc1a.js` };
    expect(isGoneDocumentLoadReport(diagnostic, 60)).toBe(true);
    expect(isGoneDocumentLoadReport(diagnostic, -60)).toBe(true);
    expect(isGoneDocumentLoadReport(diagnostic, undefined)).toBe(false);
    expect(isGoneDocumentLoadReport(diagnostic, GONE_DOCUMENT_REPORT_MS)).toBe(false);
    expect(isGoneDocumentLoadReport(diagnostic, -GONE_DOCUMENT_REPORT_MS)).toBe(false);
    expect(isGoneDocumentLoadReport({ ...diagnostic, source: diagnostic.source.replace("127.0.0.1", "localhost") }, 60)).toBe(true);
    expect(isGoneDocumentLoadReport({ ...diagnostic, source: diagnostic.source.replace("127.0.0.1", "[::1]") }, 60)).toBe(true);
    expect(isGoneDocumentLoadReport({ ...diagnostic, kind: "pageerror" }, 60)).toBe(false);
    expect(isGoneDocumentLoadReport({ ...diagnostic, text: "Error: HTTP 500" }, 60)).toBe(false);
    expect(isGoneDocumentLoadReport({ ...diagnostic, source: `${base}/en/dashboard` }, 60)).toBe(false);
    expect(isGoneDocumentLoadReport({ ...diagnostic, source: "https://example.test/_next/static/chunks/runtime.js" }, 60)).toBe(false);
    expect(isAbortedLoadReport(diagnostic)).toBe(false);
  });

  it("reads a local chunk from Firefox's script-load warning and nothing else", () => {
    const chunk = "/_next/static/chunks/51340-063a3f67e3c5d394.js";
    const warning = (url: string) =>
      `[JavaScript Warning: "Loading failed for the <script> with source “${url}”." {file: "http://127.0.0.1:42923/en/w/ws-c4ff8814c43d4839887cec352ff67791/dashboard" line: 1}]`;
    expect(failedChunkScript(warning(`http://127.0.0.1:42923${chunk}`))).toBe(chunk);
    expect(failedChunkScript(warning(`https://example.test${chunk}`))).toBeUndefined();
    expect(failedChunkScript(warning("http://127.0.0.1:42923/en/w/ws-1/dashboard"))).toBeUndefined();
    expect(failedChunkScript(`Loading failed for the <script> with source “http://127.0.0.1:42923${chunk}”.`)).toBeUndefined();
  });

  it("treats only a navigation's destroyed context as an unreadable report", () => {
    expect(isDestroyedContextError(new Error("Execution context was destroyed, most likely because of a navigation"))).toBe(true);
    expect(isDestroyedContextError(new Error("jsHandle.evaluate: Execution context was destroyed, most likely because of a navigation."))).toBe(true);
    expect(isDestroyedContextError(new Error("jsHandle.evaluate: Target page, context or browser has been closed"))).toBe(false);
    expect(isDestroyedContextError(new Error("Target page, context or browser has been closed"))).toBe(false);
    expect(isDestroyedContextError("Execution context was destroyed")).toBe(false);
  });

  it("ignores only WebKit's notice about the deliberate interactive-widget viewport key", () => {
    expect(isAppConsoleError(message("error", 'Viewport argument key "interactive-widget" not recognized and ignored.'))).toBe(false);
    expect(isAppConsoleError(message("error", 'Viewport argument key "width" not recognized and ignored.'))).toBe(true);
    expect(isAppConsoleError(message("error", "Hydration failed"))).toBe(true);
    expect(isAppConsoleError(message("warning", "Hydration failed"))).toBe(false);
  });

  it("ignores the report-only image source notices and keeps enforced policy violations", () => {
    const firefox =
      "[JavaScript Error: \"Content-Security-Policy: (Report-Only policy) The page’s settings would block the loading of a resource (img-src) at https://customermates.com/demo/avatars/people/team--max-bergmann.jpg because it violates the following directive: “img-src 'self' data: blob:”\" {file: \"http://127.0.0.1:38563/_next/static/chunks/39102-87984fcf10d26438.js\" line: 1}]";
    const webkit =
      "[Report Only] Refused to load https://customermates.com/demo/avatars/people/a.jpg because it does not appear in the img-src directive of the Content Security Policy.";
    const chromium =
      "[Report Only] Refused to load the image 'https://customermates.com/demo/avatars/people/a.jpg' because it violates the following Content Security Policy directive: \"img-src 'self' data: blob:\".";

    expect(isAppConsoleError(message("error", firefox))).toBe(false);
    expect(isAppConsoleError(message("error", webkit))).toBe(false);
    expect(isAppConsoleError(message("error", chromium))).toBe(false);
    expect(
      isAppConsoleError(
        message("error", firefox.replace("(Report-Only policy) ", "").replace("would block", "blocked")),
      ),
    ).toBe(true);
    expect(
      isAppConsoleError(
        message("error", "[Report Only] Refused to load the script 'https://evil.example/x.js' because it violates the following Content Security Policy directive: \"script-src 'self'\"."),
      ),
    ).toBe(true);
    expect(
      isAppConsoleError(
        message("error", "Refused to load the image 'https://example.test/a.png' because it violates the following Content Security Policy directive: \"img-src 'self'\"."),
      ),
    ).toBe(true);
  });

  it("ignores only cancelled loopback fetches of pages and map files, and the ResizeObserver notice", () => {
    expect(isBenignPageError("ResizeObserver loop completed with undelivered notifications.")).toBe(true);
    expect(
      isBenignPageError("Fetch API cannot load http://127.0.0.1:4127/en/dashboard?_rsc=RxfmFIOaYlZ7eL0a due to access control checks."),
    ).toBe(true);
    expect(isBenignPageError("/127.0.0.1:4139/en/records/aa729920-5046-8399-8fea-6743d6535c22 due to access control checks.")).toBe(true);
    expect(isBenignPageError("/127.0.0.1:4139/en/settings/webhook-deliveries?searchTerm=order due to access control checks.")).toBe(true);
    expect(ROUTING_LOCALES.length).toBeGreaterThan(5);
    for (const locale of ROUTING_LOCALES)
      expect(isBenignPageError(`/127.0.0.1:36675/${locale}/docs/mcp?_rsc=-yITRhulilRe5tjz due to access control checks.`), locale).toBe(true);
    expect(isBenignPageError("/127.0.0.1:46657/maps/v1/world.json due to access control checks.")).toBe(true);
    expect(
      isBenignPageError("Fetch API cannot load http://127.0.0.1:46657/maps/v1/region-4-8-5.json due to access control checks."),
    ).toBe(true);
    expect(isBenignPageError("Fetch API cannot load https://example.com/maps/v1/world.json due to access control checks.")).toBe(false);
    expect(isBenignPageError("/127.0.0.1:36675/xx/docs/mcp?_rsc=-yITRhulilRe5tjz due to access control checks.")).toBe(false);
    expect(isBenignPageError("Fetch API cannot load http://127.0.0.1:4127/api/v1/records/query due to access control checks.")).toBe(false);
    expect(isBenignPageError("/127.0.0.1:4127/_next/static/chunks/app.js due to access control checks.")).toBe(false);
    expect(isBenignPageError("/127.0.0.1:4127/entries due to access control checks.")).toBe(false);
    expect(isBenignPageError("/127.0.0.1:4127/en/dashboard?_rsc=RxfmFIOaYlZ7eL0a due to access control checks.")).toBe(true);
    expect(isBenignPageError("Unhandled: /127.0.0.1:4127/en/dashboard?_rsc=abc due to access control checks.")).toBe(false);
    expect(isBenignPageError("/127.0.0.1:4127/en/dashboard?_rsc=abc due to access control checks. Retry")).toBe(false);
    expect(isBenignPageError("Fetch API cannot load https://example.com/en/x?_rsc=abc due to access control checks.")).toBe(false);
    expect(isBenignPageError("TypeError: Load failed")).toBe(false);
  });

  it("names only chunks whose load WebKit cancelled, and the chunk a ChunkLoadError failed on", () => {
    const request = (url: string, errorText: string | null) =>
      ({ url: () => url, failure: () => (errorText === null ? null : { errorText }) }) as Parameters<
        typeof cancelledChunk
      >[0];
    expect(cancelledChunk(request("http://127.0.0.1:4464/_next/static/chunks/0o5-v3u6exb5z.js", "Load request cancelled"))).toBe(
      "/_next/static/chunks/0o5-v3u6exb5z.js",
    );
    expect(cancelledChunk(request("http://127.0.0.1:4464/_next/static/chunks/0o5-v3u6exb5z.js", "Could not connect to the server."))).toBeUndefined();
    expect(cancelledChunk(request("http://127.0.0.1:4464/_next/static/chunks/0o5-v3u6exb5z.js", null))).toBeUndefined();
    expect(cancelledChunk(request("http://127.0.0.1:4464/en/records?_rsc=abc", "Load request cancelled"))).toBeUndefined();
    expect(
      chunkLoadErrorChunk("ChunkLoadError: Failed to load chunk /_next/static/chunks/0o5-v3u6exb5z.js from module 700662"),
    ).toBe("/_next/static/chunks/0o5-v3u6exb5z.js");
    expect(chunkLoadErrorChunk("Failed to load chunk /_next/static/chunks/0o5-v3u6exb5z.js from module 700662")).toBeUndefined();
    expect(chunkLoadErrorChunk("TypeError: Load failed")).toBeUndefined();
  });
});
