import type { ProviderFileResult } from "../address-lookup-request";

import { productUserAgent } from "@/core/config/brand";
import { MINUTE_MS } from "@/core/utils/date";

import { requestProviderFile } from "../address-lookup-request";

const POSTAL_CODE_USER_AGENT = productUserAgent("self-hosting", "postal codes");

const CONTENT_TYPES = new Set([
  "application/zip",
  "application/x-zip",
  "application/x-zip-compressed",
  "application/octet-stream",
  "binary/octet-stream",
]);

export function downloadPostalCodeFile(url: URL): Promise<ProviderFileResult> {
  return requestProviderFile(url, {
    timeoutMs: MINUTE_MS,
    maxBytes: 32 * 1024 * 1024,
    userAgent: POSTAL_CODE_USER_AGENT,
    contentTypes: CONTENT_TYPES,
  });
}
