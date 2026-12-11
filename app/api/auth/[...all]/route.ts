import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/core/auth/better-auth";
import { withClientAddress } from "@/core/network/client-address";

export const { GET, POST } = toNextJsHandler((request: Request) => auth.handler(withClientAddress(request)));
