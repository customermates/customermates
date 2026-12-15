import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/features/auth/better-auth";
import { withClientAddress } from "@/core/network/client-address";

export const { GET, POST } = toNextJsHandler(async (request: Request) =>
  auth.handler(await withClientAddress(request)),
);
