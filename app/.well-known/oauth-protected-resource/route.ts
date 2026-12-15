import { oAuthProtectedResourceMetadata } from "better-auth/plugins";

import { auth } from "@/features/auth/better-auth";
import { publicOAuthMetadata } from "@/features/auth/oauth-discovery-request";

export const GET = publicOAuthMetadata(oAuthProtectedResourceMetadata(auth));
