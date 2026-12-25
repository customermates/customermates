import { headers } from "next/headers";

import { sha256Hex } from "@/core/utils/hmac";

import { clientAddress } from "./client-address";

export async function visitorKey(request?: { headers: Pick<Headers, "get"> }): Promise<string | null> {
  const address = clientAddress(request?.headers ?? (await headers()));
  return address ? sha256Hex(address).slice(0, 32) : null;
}
