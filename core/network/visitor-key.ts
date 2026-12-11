import { createHash } from "node:crypto";

import { headers } from "next/headers";

import { clientAddress } from "./client-address";

export async function visitorKey(request?: { headers: Pick<Headers, "get"> }): Promise<string | null> {
  const address = clientAddress(request?.headers ?? (await headers()));
  return address ? createHash("sha256").update(address).digest("hex").slice(0, 32) : null;
}
