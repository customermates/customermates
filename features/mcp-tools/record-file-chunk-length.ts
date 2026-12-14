import type { RecordFileTextChunk } from "@/features/record-file-index/record-file-text-chunk";

import { untrustedText } from "./untrusted-record-content";

export function recordFileChunkWireLength(chunk: RecordFileTextChunk): number {
  return JSON.stringify({ ...chunk, text: untrustedText(chunk.text) }).length;
}
