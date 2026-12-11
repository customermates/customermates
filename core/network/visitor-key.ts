import { createHash } from "node:crypto";

import { headers } from "next/headers";

import { clientAddress } from "./client-address";

const UNKNOWN_VISITOR = "visitor:unknown";

export async function visitorKey(request?: { headers: Pick<Headers, "get"> }): Promise<string> {
  const address = clientAddress(request?.headers ?? (await headers()));
  return createHash("sha256")
    .update(address ?? UNKNOWN_VISITOR)
    .digest("hex")
    .slice(0, 32);
}
