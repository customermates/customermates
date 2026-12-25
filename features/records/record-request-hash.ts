import { sha256Hex } from "@/core/utils/hmac";

import { canonicalRecordJson } from "./record-json";

export const recordRequestHash = (request: unknown) => sha256Hex(canonicalRecordJson(request));
