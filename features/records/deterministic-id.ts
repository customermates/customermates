import { sha256Hex } from "@/core/utils/hmac";

export function deterministicId(companyId: string, key: string): string {
  const hash = sha256Hex(`customermates:records:v2:${companyId}:${key}`);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
