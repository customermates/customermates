import { localAgentProviderRequest } from "./local-agent-provider.mjs";
import { localCalendarRequest } from "./local-calendar-provider.mjs";
import { localEmailRequest } from "./local-email-provider.mjs";
import { localLemonSqueezyRequest } from "./local-lemonsqueezy-provider.mjs";
import { localOAuthRequest } from "./local-oauth-provider.mjs";
import { localResendRequest } from "./local-resend-provider.mjs";
import { localStripeRequest } from "./local-stripe-provider.mjs";
import { installNetworkGuard } from "./network-guard-core.mjs";

installNetworkGuard({
  flag: "CRM_LOCAL_TEST_TRANSPORT",
  urls: ["BASE_URL", "DATABASE_URL", "DIRECT_URL", "WORKFLOW_LOCAL_BASE_URL"],
  databasePattern: /^\/crm_e2e(?:_[a-z0-9_]+)?$/,
  providers: [
    localAgentProviderRequest,
    localCalendarRequest,
    localEmailRequest,
    localLemonSqueezyRequest,
    localOAuthRequest,
    localResendRequest,
    localStripeRequest,
  ],
});
