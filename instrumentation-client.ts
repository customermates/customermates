import { watchLeavingPage } from "@/core/browser/leaving-page";
import { installRandomUuidFallback } from "@/core/browser/random-uuid-fallback";
import { installBrowserErrorHandlers } from "@/core/observability/install-browser-handlers";
import { BOT_PROTECTED_ROUTES } from "@/core/security/bot-protected-routes";
import { initBotId } from "botid/client/core";

installRandomUuidFallback();

if (typeof window !== "undefined") watchLeavingPage();

if (process.env.NEXT_PUBLIC_BOT_PROTECTION === "botid" && typeof window !== "undefined")
  initBotId({ protect: BOT_PROTECTED_ROUTES });

installBrowserErrorHandlers();
