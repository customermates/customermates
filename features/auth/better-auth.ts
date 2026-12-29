import { prismaAdapter } from "better-auth/adapters/prisma";
import { oAuthProxy, mcp, magicLink, emailOTP } from "better-auth/plugins";
import { apiKey } from "@better-auth/api-key";
import { nextCookies } from "better-auth/next-js";
import { betterAuth } from "better-auth/minimal";
import { z } from "zod";
import { APIError, createAuthMiddleware, getOAuthState, getSessionFromCtx } from "better-auth/api";
import * as ErrorReporter from "@/core/observability/server";

import { prisma } from "@/prisma/db";
import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { getTransactionClient } from "@/core/decorators/transaction-context";
import { env } from "@/env";
import { callbackUrlSchema } from "@/features/auth/callback-url.schema";
import { magicLinkWithSignup, signupOfMagicLink } from "@/features/auth/magic-link-signup";
import { PASSWORD_REMOVED_COOKIE_NAME, passwordRemovedCookie } from "@/features/auth/password-removed-mark";
import { SignupLastPageSchema } from "@/features/acquisition/signup-last-page";
import { EncodedSignupCampaignSchema } from "@/features/acquisition/signup-campaign";
import { onboardingIntentFromPath, pathWithOnboardingIntent } from "@/features/company/onboarding-intent-url";
import { API_KEY_MAX_EXPIRATION_DAYS, API_KEY_MIN_EXPIRATION_DAYS } from "@/features/api-key/api-key-expiration";
import { API_KEY_NAME_MAX_LENGTH, API_KEY_NAME_MIN_LENGTH } from "@/features/api-key/api-key-name";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/core/validation/validation.utils";
import { apiKeyRouteAction, decideApiKeyRoute } from "@/core/auth/api-key-route-guard";
import { weakPasswordRefusal } from "@/core/auth/password-guard";
import { unverifiedPasswordSignInRefusal } from "@/core/auth/unverified-password-sign-in";
import {
  MCP_AUTHORIZE_PATH,
  MCP_CONSENT_PAGE_PATH,
  MCP_LIBRARY_CONSENT_PATH,
  MCP_SESSION_PATH,
  MCP_TOKEN_PATH,
  authorizationCodeFromTokenRequest,
  consentCodeFromAuthorizeRedirect,
  isApprovedMcpAuthorizationCodeValue,
  issuedAccessToken,
  resourceFromTokenRequest,
  tokenGrantFromRequest,
} from "@/features/auth/mcp-authorization-code";
import { MCP_ENDPOINT_PATH, mcpWorkspaceIdFromResource } from "@/features/auth/mcp-resource";
import { admitMcpClientRegistration } from "@/features/auth/mcp-client-registration-limit";
import {
  MCP_CLIENT_REGISTRATION_PATH,
  isUsableMcpRedirectUri,
  mcpClientRegistrationRefusal,
} from "@/features/auth/mcp-redirect-uri";
import { refusesDisposableEmail } from "@/features/auth/disposable-email";
import { demoGrantPruneWhere } from "@/features/connected-apps/demo-connected-apps";
import { DISPOSABLE_EMAIL_CODE, MAGIC_LINK_RATE_LIMITED_CODE } from "@/features/auth/magic-link-limit";
import {
  PASSWORD_RESET_RATE_LIMITED_CODE,
  PASSWORD_RESET_REQUEST_PATH,
  SIGN_IN_EMAIL_PATH,
  SIGN_IN_FAILED_CODE,
  SIGN_IN_RATE_LIMITED_CODE,
  failureCodeOf,
  signInEmailFromBody,
} from "@/features/auth/sign-in-attempt-limit";
import { authIpAddressOptions } from "@/core/network/client-address";
import {
  EMAIL_CODE_ALLOWED_ATTEMPTS,
  EMAIL_CODE_EXPIRES_IN_SECONDS,
  EMAIL_CODE_LENGTH,
  RETIRED_VERIFICATION_LINK_PARAM,
  RETIRED_VERIFICATION_LINK_VALUE,
} from "@/features/auth/email-code";

const MAGIC_LINK_EXPIRES_IN_SECONDS = 15 * 60;

const MAGIC_LINK_REQUEST_PATH = "/sign-in/magic-link";

const MAGIC_LINK_VERIFY_PATH = "/magic-link/verify";

const VERIFICATION_LINK_PATH = "/verify-email";

const PASSWORD_SIGN_UP_PATH = "/sign-up/email";

const PROVIDER_CALLBACK_PATH = "/callback/:id";

const PROVIDER_TOKEN_SIGN_IN_PATH = "/sign-in/social";

const EMAIL_CODE_HTTP_PATHS = [
  "/send-verification-email",
  "/email-otp/send-verification-otp",
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/sign-in/email-otp",
  "/email-otp/request-password-reset",
  "/forget-password/email-otp",
  "/email-otp/reset-password",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
];

const RETIRED_VERIFICATION_LINK_LANDING = `/auth/verify-email?${RETIRED_VERIFICATION_LINK_PARAM}=${RETIRED_VERIFICATION_LINK_VALUE}`;

function retiredVerificationLinkLanding(callbackURL: unknown): string {
  const requested = typeof callbackURL === "string" ? callbackURL : undefined;
  const onboardingIntent = onboardingIntentFromPath(
    requested && callbackUrlSchema.safeParse(requested).success ? requested : undefined,
  );
  return onboardingIntent.status === "valid"
    ? pathWithOnboardingIntent(RETIRED_VERIFICATION_LINK_LANDING, onboardingIntent.intent)
    : RETIRED_VERIFICATION_LINK_LANDING;
}

function refuseDisposableEmail(email: string): void {
  if (!refusesDisposableEmail(email)) return;
  throw new APIError("BAD_REQUEST", { code: DISPOSABLE_EMAIL_CODE, message: "Disposable email addresses are refused" });
}

async function refuseUnprovenMemberAddress(email: string): Promise<void> {
  const { getUserRepo } = await import("@/core/di");
  if (!(await getUserRepo().findAnyMembershipUnscoped(email))) return;
  throw new APIError("FORBIDDEN", { message: "address not confirmed" });
}

type MicrosoftAddressClaims = {
  email?: string;
  verified_primary_email?: string[];
  verified_secondary_email?: string[];
};

function microsoftVouchesFor(profile: MicrosoftAddressClaims): boolean {
  const provenAddresses = [profile.verified_primary_email ?? [], profile.verified_secondary_email ?? []].flat();
  return profile.email !== undefined && provenAddresses.includes(profile.email);
}

const socialProviders = {
  ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
        },
      }
    : {}),
  ...(env.AZURE_AD_CLIENT_ID && env.AZURE_AD_CLIENT_SECRET
    ? {
        microsoft: {
          clientId: env.AZURE_AD_CLIENT_ID,
          clientSecret: env.AZURE_AD_CLIENT_SECRET,
          tenantId: "common",
          mapProfileToUser: (profile: MicrosoftAddressClaims) => ({ emailVerified: microsoftVouchesFor(profile) }),
        },
      }
    : {}),
};

export const enabledSocialProviders = {
  google: "google" in socialProviders,
  microsoft: "microsoft" in socialProviders,
};

const oauthProxy =
  env.OAUTH_PROXY_URL && env.OAUTH_PROXY_SECRET
    ? oAuthProxy({
        productionURL: env.OAUTH_PROXY_URL,
        secret: env.OAUTH_PROXY_SECRET,
      })
    : null;

const baseUrlProtocol = new URL(env.BASE_URL).protocol === "https:" ? "https" : "http";

const CHANGE_PASSWORD_PATH = "/change-password";

const API_KEY_HEADER = "x-api-key";

export const auth = betterAuth({
  baseURL: {
    allowedHosts: env.AUTH_ALLOWED_HOSTS,
    fallback: env.BASE_URL,
    protocol: baseUrlProtocol,
  },

  advanced: {
    cookiePrefix: "app",
    useSecureCookies: baseUrlProtocol === "https",
    ipAddress: authIpAddressOptions(),
  },

  disabledPaths: [MCP_LIBRARY_CONSENT_PATH, MCP_SESSION_PATH, MAGIC_LINK_REQUEST_PATH, ...EMAIL_CODE_HTTP_PATHS],

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.request && (ctx.request.headers.has(API_KEY_HEADER) || ctx.headers?.has(API_KEY_HEADER))) {
        throw new APIError("FORBIDDEN", {
          code: "API_KEY_NOT_ACCEPTED",
          message: "API keys are not accepted on the auth endpoints",
        });
      }

      if (ctx.path === MCP_AUTHORIZE_PATH) {
        const redirectUri = typeof ctx.query?.redirect_uri === "string" ? ctx.query.redirect_uri : null;
        if (redirectUri !== null && !isUsableMcpRedirectUri(redirectUri)) {
          throw new APIError("BAD_REQUEST", {
            error: "invalid_request",
            error_description: "redirect_uri is not an address this server returns to",
          });
        }
      }

      const weakPassword = await weakPasswordRefusal({
        path: ctx.path,
        body: ctx.body,
        query: ctx.query,
        emailForResetToken: async (token) => {
          const verification = await prisma.authVerification.findFirst({
            where: { identifier: `reset-password:${token}` },
            select: { value: true },
          });
          if (!verification) return null;
          const user = await prisma.authUser.findUnique({ where: { id: verification.value }, select: { email: true } });
          return user?.email ?? null;
        },
        sessionEmail: async () => (await getSessionFromCtx(ctx))?.user.email ?? null,
      });
      if (weakPassword) throw weakPassword;

      if (ctx.path === VERIFICATION_LINK_PATH) {
        if (ctx.request) throw ctx.redirect(retiredVerificationLinkLanding(ctx.query?.callbackURL));
        throw new APIError("GONE", {
          code: "VERIFICATION_LINK_RETIRED",
          message: "Email addresses are confirmed by code",
        });
      }

      if (ctx.path === CHANGE_PASSWORD_PATH) return { context: { body: { ...ctx.body, revokeOtherSessions: true } } };

      if (ctx.path === SIGN_IN_EMAIL_PATH) {
        const email = signInEmailFromBody(ctx.body);
        if (!email) return;
        const { getAuthService } = await import("@/core/di");
        if (await getAuthService().signInAttemptsExhausted(email)) {
          throw new APIError("TOO_MANY_REQUESTS", {
            code: SIGN_IN_RATE_LIMITED_CODE,
            message: "Too many failed sign-in attempts for this email",
          });
        }
        const unverified = await unverifiedPasswordSignInRefusal({
          body: ctx.body,
          findUnverifiedCredential: async (address) => {
            const user = await prisma.authUser.findFirst({
              where: { email: { equals: address, mode: "insensitive" }, emailVerified: false },
              select: { authaccounts: { where: { providerId: "credential" }, select: { password: true } } },
            });
            return user ? { passwordHash: user.authaccounts[0]?.password ?? null } : null;
          },
          verifyPassword: (hash, password) => ctx.context.password.verify({ hash, password }),
          hashPassword: (password) => ctx.context.password.hash(password),
        });
        if (unverified) throw unverified;
        return;
      }

      if (ctx.path === PASSWORD_RESET_REQUEST_PATH) {
        const email = signInEmailFromBody(ctx.body);
        if (!email) return;
        const { getAuthService } = await import("@/core/di");
        if (!(await getAuthService().recordPasswordResetRequested(email))) {
          throw new APIError("TOO_MANY_REQUESTS", {
            code: PASSWORD_RESET_RATE_LIMITED_CODE,
            message: "Too many password reset requests for this email",
          });
        }
        return;
      }

      const apiKeyAction = apiKeyRouteAction(ctx.path);
      if (apiKeyAction) {
        if (ctx.request) throw new APIError("NOT_FOUND", { code: "NOT_FOUND", message: "Not found" });

        const session = await getSessionFromCtx(ctx, { disableCookieCache: true });
        if (!session) return;

        const { getActiveWorkspaceService } = await import("@/core/di");
        const member = await runWithoutTenant(() =>
          getActiveWorkspaceService().resolveMembership(session, ctx.headers ?? new Headers()),
        );
        const decision = decideApiKeyRoute(apiKeyAction, member);
        if (decision === "inactive")
          throw new APIError("FORBIDDEN", { code: "USER_INACTIVE", message: "User is not active" });
        if (decision === "permissionDenied") {
          throw new APIError("FORBIDDEN", {
            code: "PERMISSION_DENIED",
            message: `Access denied. Required permissions: ${apiKeyAction} on api`,
          });
        }
        return;
      }

      if (ctx.path === MCP_CLIENT_REGISTRATION_PATH) {
        const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
        const admission = admitMcpClientRegistration(ctx.headers);
        if (!admission.allowed) {
          throw new APIError(
            "TOO_MANY_REQUESTS",
            { message: "Too many requests. Please try again later." },
            { ...headers, "Retry-After": String(admission.retryAfterSeconds) },
          );
        }
        const refusal = mcpClientRegistrationRefusal(ctx.body);
        if (refusal) throw new APIError("BAD_REQUEST", refusal, headers);
        return;
      }

      if (ctx.path !== MCP_TOKEN_PATH) return;

      const refreshGrant = tokenGrantFromRequest(ctx.body);
      if (refreshGrant?.type === "refresh_token") {
        const live = await prisma.oauthAccessToken.findUnique({
          where: { refreshToken: refreshGrant.refreshToken },
          select: { id: true },
        });
        if (live) return;
        const { getAuthService } = await import("@/core/di");
        const used = await getAuthService().findUsedMcpRefreshToken(refreshGrant.refreshToken);
        if (!used) return;
        await revokeMcpTokenFamily(used.userId, used.clientId);
        throw new APIError("UNAUTHORIZED", {
          error: "invalid_grant",
          error_description: "the refresh token was already used; every token of this connection is revoked",
        });
      }

      const code = authorizationCodeFromTokenRequest(ctx.body);
      if (code === null) return;

      const verification = code
        ? await prisma.authVerification.findFirst({ where: { identifier: code }, select: { value: true } })
        : null;
      if (isApprovedMcpAuthorizationCodeValue(verification?.value)) return;

      throw new APIError("UNAUTHORIZED", {
        error: "invalid_grant",
        error_description: "authorization code was not approved",
      });
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path === CHANGE_PASSWORD_PATH) {
        const userId = changedPasswordUserId(ctx.context.returned);
        if (userId) await revokeOauthTokens(userId);
        return;
      }

      if (ctx.path === SIGN_IN_EMAIL_PATH) {
        const email = signInEmailFromBody(ctx.body);
        if (!email) return;
        const failure = failureCodeOf(ctx.context.returned);
        const { getAuthService } = await import("@/core/di");
        if (failure === SIGN_IN_FAILED_CODE) await getAuthService().recordSignInFailure(email);
        else if (failure === null) await getAuthService().clearSignInFailures(email);
        return;
      }

      if (ctx.path === MCP_AUTHORIZE_PATH) {
        const resourceCompanyId = mcpWorkspaceIdFromResource(ctx.query?.resource, env.BASE_URL);
        const consentCode = consentCodeFromAuthorizeRedirect(
          ctx.context.responseHeaders?.get("location"),
          env.BASE_URL,
        );
        if (!resourceCompanyId || !consentCode) return;

        const { getAuthService } = await import("@/core/di");
        await getAuthService().bindMcpAuthorizationResource(consentCode, resourceCompanyId);
        return;
      }

      if (ctx.path !== MCP_TOKEN_PATH) return;

      const accessToken = issuedAccessToken(ctx.context.returned);
      if (!accessToken) return;

      const grant = tokenGrantFromRequest(ctx.body);
      const { getAuthService } = await import("@/core/di");
      const binding =
        grant?.type === "authorization_code"
          ? await getAuthService().consumeMcpAuthorizationCodeWorkspace(grant.code)
          : grant?.type === "refresh_token"
            ? await prisma.oauthAccessToken.findUnique({
                where: { refreshToken: grant.refreshToken },
                select: { companyId: true, accountWide: true, visitorSessionId: true },
              })
            : null;
      const previous =
        grant?.type === "refresh_token"
          ? await prisma.oauthAccessToken.findUnique({
              where: { refreshToken: grant.refreshToken },
              select: { userId: true, clientId: true, refreshTokenExpiresAt: true },
            })
          : null;

      if (!binding) {
        await prisma.oauthAccessToken.deleteMany({ where: { accessToken } });
        throw new APIError("UNAUTHORIZED", {
          error: "invalid_grant",
          error_description: "the grant was not approved on the consent screen",
        });
      }

      const { companyId, accountWide } = binding;
      const requestedCompanyId = mcpWorkspaceIdFromResource(resourceFromTokenRequest(ctx.body), env.BASE_URL);
      if (requestedCompanyId && requestedCompanyId !== companyId) {
        await prisma.oauthAccessToken.deleteMany({ where: { accessToken } });
        throw new APIError("BAD_REQUEST", {
          error: "invalid_target",
          error_description: "the grant is bound to another workspace than the requested resource",
        });
      }

      const visitorSessionId = env.APP_MODE === "demo" ? binding.visitorSessionId : null;
      await prisma.oauthAccessToken.update({
        where: { accessToken },
        data: { companyId, accountWide, visitorSessionId },
      });
      if (grant?.type === "refresh_token" && previous) {
        const { count } = await prisma.oauthAccessToken.deleteMany({ where: { refreshToken: grant.refreshToken } });
        if (previous.userId) {
          await getAuthService().recordUsedMcpRefreshToken({
            refreshToken: grant.refreshToken,
            userId: previous.userId,
            clientId: previous.clientId,
            expiresAt: previous.refreshTokenExpiresAt,
          });
        }
        if (count === 0) {
          if (previous.userId) await revokeMcpTokenFamily(previous.userId, previous.clientId);
          else await prisma.oauthAccessToken.deleteMany({ where: { accessToken } });
          throw new APIError("UNAUTHORIZED", {
            error: "invalid_grant",
            error_description: "the refresh token was already used; every token of this connection is revoked",
          });
        }
      }
      if (env.APP_MODE === "demo") await prisma.oauthAccessToken.deleteMany({ where: demoGrantPruneWhere(new Date()) });
    }),
  },

  rateLimit: {
    customRules: {
      "/magic-link/verify": { window: 60, max: 10 },
      "/sign-up/email": { window: 3600, max: 10 },
      "/sign-in/email": { window: 300, max: 10 },
    },
  },

  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),

  databaseHooks: {
    user: {
      create: {
        before: async (user, context) => {
          const state = await getOAuthState();
          if (!state) refuseDisposableEmail(user.email);
          if (!user.emailVerified && context?.path !== PASSWORD_SIGN_UP_PATH)
            await refuseUnprovenMemberAddress(user.email);
          const signup =
            context?.path === MAGIC_LINK_VERIFY_PATH ? signupOfMagicLink(context.request?.url, user.email) : state;
          const lastPage = SignupLastPageSchema.safeParse(signup?.signupLastPage);
          const campaign = EncodedSignupCampaignSchema.safeParse(signup?.signupCampaign);
          if (!lastPage.success && !campaign.success) return undefined;
          return {
            data: {
              ...user,
              ...(lastPage.success ? { signupLastPage: lastPage.data } : {}),
              ...(campaign.success ? { signupCampaign: campaign.data } : {}),
            },
          };
        },
      },
      update: {
        after: async (user, context) => {
          if (context?.path !== MAGIC_LINK_VERIFY_PATH || !user.emailVerified) return;
          await handOverToProvenOwner(user, context.context.newSession?.session.id);
        },
      },
    },
    session: {
      create: {
        after: async (session, context) => {
          const providerId = context ? providerOfSignIn(context) : null;
          if (providerId && !(await keepSessionOfStandingAccount(session, providerId))) return;

          try {
            const authUser = await prisma.authUser.findUnique({ where: { id: session.userId } });
            if (authUser?.companyId) {
              const { getUserRepo } = await import("@/core/di");
              await getUserRepo().markMembershipActiveUnscoped(authUser.email, authUser.companyId);
            }
          } catch (error) {
            ErrorReporter.captureException(error);
          }
        },
      },
    },
    account: {
      create: {
        before: async (account) => {
          if (account.providerId === "credential") return;

          const authUser = await prisma.authUser.findUnique({
            where: { id: account.userId },
            select: { email: true, emailVerified: true },
          });
          if (!authUser || authUser.emailVerified) return;
          await handOverToProvenOwner({ id: account.userId, email: authUser.email });
        },
      },
      delete: {
        before: (account, context) => {
          if (context?.path !== MAGIC_LINK_VERIFY_PATH || account.providerId !== "credential") return Promise.resolve();
          const { value, options } = passwordRemovedCookie(account.userId);
          context.setCookie(PASSWORD_REMOVED_COOKIE_NAME, value, options);
          return Promise.resolve();
        },
      },
    },
  },

  user: {
    modelName: "AuthUser",
    additionalFields: {
      companyId: {
        type: "string",
        required: false,
        defaultValue: null,
        input: false,
      },
      signupLastPage: {
        type: "string",
        required: false,
        defaultValue: null,
        input: false,
        returned: false,
      },
      signupCampaign: {
        type: "string",
        required: false,
        defaultValue: null,
        input: false,
        returned: false,
      },
    },
  },

  account: {
    modelName: "AuthAccount",
    accountLinking: {
      requireLocalEmailVerified: false,
    },
  },

  session: {
    modelName: "AuthSession",
    cookieCache: {
      enabled: env.APP_MODE === "demo",
      maxAge: 30 * 24 * 60 * 60,
    },
  },

  verification: {
    modelName: "AuthVerification",
  },

  emailAndPassword: {
    enabled: true,
    autoSignIn: false,
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: PASSWORD_MAX_LENGTH,
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async ({ user }) => {
      if (user.emailVerified) {
        await revokeOauthTokens(user.id);
        return;
      }

      await revokeUnprovenAccess(user.id, { removeAccounts: false });
    },
    sendResetPassword: async ({ user, url }) => {
      const { getAuthService } = await import("@/core/di");
      await getAuthService().sendResetPasswordEmail({ to: user.email, url });
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
  },

  socialProviders,

  plugins: [
    ...(oauthProxy ? [oauthProxy] : []),
    apiKey({
      apiKeyHeaders: API_KEY_HEADER,
      rateLimit: {
        enabled: false,
      },
      enableSessionForAPIKeys: true,
      minimumNameLength: API_KEY_NAME_MIN_LENGTH,
      maximumNameLength: API_KEY_NAME_MAX_LENGTH,
      keyExpiration: {
        minExpiresIn: API_KEY_MIN_EXPIRATION_DAYS,
        maxExpiresIn: API_KEY_MAX_EXPIRATION_DAYS,
      },
    }),
    mcp({
      loginPage: "/auth/signin",
      resource: `${env.BASE_URL}${MCP_ENDPOINT_PATH}`,
      oidcConfig: {
        loginPage: "/auth/signin",
        consentPage: MCP_CONSENT_PAGE_PATH,
        requirePKCE: true,
        allowPlainCodeChallengeMethod: false,
        accessTokenExpiresIn: 3600,
        refreshTokenExpiresIn: 60 * 60 * 24 * 30,
      },
    }),
    magicLink({
      expiresIn: MAGIC_LINK_EXPIRES_IN_SECONDS,
      disableSignUp: false,
      storeToken: "hashed",
      sendMagicLink: async ({ email, url, metadata }) => {
        refuseDisposableEmail(email);
        const { getAuthService } = await import("@/core/di");
        const authService = getAuthService();
        if (!(await authService.recordMagicLinkIssued(email))) {
          throw new APIError("TOO_MANY_REQUESTS", {
            code: MAGIC_LINK_RATE_LIMITED_CODE,
            message: "Too many sign-in links were requested for this email",
          });
        }
        await authService.sendMagicLinkEmail({ to: email, url: magicLinkWithSignup(url, email, metadata) });
      },
    }),
    emailOTP({
      overrideDefaultEmailVerification: true,
      otpLength: EMAIL_CODE_LENGTH,
      expiresIn: EMAIL_CODE_EXPIRES_IN_SECONDS,
      allowedAttempts: EMAIL_CODE_ALLOWED_ATTEMPTS,
      storeOTP: "hashed",
      disableSignUp: true,
      sendVerificationOTP: async ({ email, otp, type }) => {
        if (type !== "email-verification") {
          throw new APIError("BAD_REQUEST", {
            code: "EMAIL_CODE_TYPE_REFUSED",
            message: "Only email confirmation codes are sent",
          });
        }
        refuseDisposableEmail(email);
        const { getAuthService } = await import("@/core/di");
        await getAuthService().sendVerificationCodeEmail({ to: email, code: otp });
      },
    }),
    nextCookies(),
  ],
});

export async function bindApiKeyToCompany(keyId: string, authUserId: string, companyId: string): Promise<boolean> {
  const bound = await prisma.apikey.updateMany({
    where: { id: keyId, referenceId: authUserId, companyId: null },
    data: { companyId },
  });
  return bound.count === 1;
}

export async function deleteApiKeyUnscoped(keyId: string): Promise<void> {
  await prisma.apikey.deleteMany({ where: { id: keyId } });
}

export async function issueExpiringApiKey(args: {
  authUserId: string;
  companyId: string;
  name: string;
  expiresAt: Date;
  metadata?: string;
}): Promise<{ id: string; key: string }> {
  const created = await auth.api.createApiKey({
    body: { name: args.name, userId: args.authUserId, expiresIn: API_KEY_MIN_EXPIRATION_DAYS * 24 * 60 * 60 },
  });
  const bound = await prisma.apikey.updateMany({
    where: { id: created.id, referenceId: args.authUserId, companyId: null },
    data: {
      companyId: args.companyId,
      expiresAt: args.expiresAt,
      ...(args.metadata === undefined ? {} : { metadata: args.metadata }),
    },
  });
  if (bound.count !== 1) {
    await deleteApiKeyUnscoped(created.id);
    throw new Error("API key could not be bound to its workspace");
  }
  return { id: created.id, key: created.key };
}

export async function revokeApiKeysNamed(companyId: string, name: string): Promise<number> {
  const removed = await prisma.apikey.deleteMany({ where: { companyId, name } });
  return removed.count;
}

export async function apiKeyRequestsNamed(companyId: string, name: string): Promise<number> {
  const used = await prisma.apikey.aggregate({ where: { companyId, name }, _sum: { requestCount: true } });
  return used._sum.requestCount ?? 0;
}

export async function countApiKeyRequest(keyId: string, limit: number): Promise<boolean> {
  const counted = await prisma.apikey.updateMany({
    where: { id: keyId, requestCount: { lt: limit } },
    data: { requestCount: { increment: 1 } },
  });
  return counted.count === 1;
}

export async function revokeMembershipCredentials(authUserId: string, companyId: string): Promise<number> {
  const apiKeys = await (getTransactionClient<typeof prisma>() ?? prisma).apikey.deleteMany({
    where: { referenceId: authUserId, companyId },
  });
  await (getTransactionClient<typeof prisma>() ?? prisma).oauthAccessToken.updateMany({
    where: { userId: authUserId, companyId },
    data: { companyId: null },
  });
  return apiKeys.count;
}

export async function revokeOauthClientTokens(args: { authUserId: string; clientId: string }): Promise<number> {
  const tokens = await (getTransactionClient<typeof prisma>() ?? prisma).oauthAccessToken.deleteMany({
    where: { userId: args.authUserId, clientId: args.clientId },
  });
  return tokens.count;
}

export async function deleteApiKeysForIdentities(identityIds: string[]): Promise<void> {
  await (getTransactionClient<typeof prisma>() ?? prisma).apikey.deleteMany({
    where: { referenceId: { in: identityIds } },
  });
}

async function revokeOauthTokens(userId: string): Promise<number> {
  const { getAuthService } = await import("@/core/di");
  await getAuthService().revokeMcpAuthorizationCodes(userId);
  const tokens = await prisma.oauthAccessToken.deleteMany({ where: { userId } });
  return tokens.count;
}

async function revokeMcpTokenFamily(userId: string, clientId: string): Promise<void> {
  await prisma.oauthAccessToken.deleteMany({ where: { userId, clientId } });
}

const ChangedPasswordResultSchema = z.object({ user: z.object({ id: z.string() }) });

function changedPasswordUserId(returned: unknown): string | null {
  const result = ChangedPasswordResultSchema.safeParse(returned);
  return result.success ? result.data.user.id : null;
}

async function revokeUnprovenAccess(
  userId: string,
  options: { removeAccounts: boolean; keepSessionId?: string },
): Promise<number> {
  const accounts = options.removeAccounts ? await prisma.authAccount.deleteMany({ where: { userId } }) : { count: 0 };
  const { getPasskeyRepo } = await import("@/core/di");
  const passkeys = await getPasskeyRepo().deletePasskeysOfLogin(userId);
  const sessions = await prisma.authSession.deleteMany({
    where: { userId, ...(options.keepSessionId ? { id: { not: options.keepSessionId } } : {}) },
  });

  return accounts.count + passkeys + sessions.count + (await revokeUnprovenIntegrations(userId));
}

async function revokeUnprovenIntegrations(userId: string): Promise<number> {
  const apiKeys = await prisma.apikey.deleteMany({ where: { referenceId: userId } });
  const tokens = await revokeOauthTokens(userId);
  const { getAuthService } = await import("@/core/di");
  const consents = await getAuthService().revokeOauthConsents(userId);

  return apiKeys.count + tokens + consents;
}

const ProviderOfTokenSignInSchema = z.object({ provider: z.string() });

function providerOfSignIn(context: { path: string; params?: unknown; body?: unknown }): string | null {
  if (context.path === SIGN_IN_EMAIL_PATH) return "credential";
  if (context.path === PROVIDER_CALLBACK_PATH)
    return z.object({ id: z.string() }).safeParse(context.params).data?.id ?? null;
  if (context.path === PROVIDER_TOKEN_SIGN_IN_PATH)
    return ProviderOfTokenSignInSchema.safeParse(context.body).data?.provider ?? null;
  return null;
}

async function keepSessionOfStandingAccount(
  session: { id: string; userId: string },
  providerId: string,
): Promise<boolean> {
  const account = await prisma.authAccount.findFirst({
    where: { userId: session.userId, providerId },
    select: { id: true },
  });
  if (account) return true;

  await prisma.authSession.deleteMany({ where: { id: session.id } });
  return false;
}

async function handOverToProvenOwner(owner: { id: string; email: string }, ownSessionId?: string): Promise<void> {
  const removed = await revokeUnprovenAccess(owner.id, { removeAccounts: true, keepSessionId: ownSessionId });
  if (removed === 0) return;

  try {
    const { getAuthService } = await import("@/core/di");
    await getAuthService().sendAccountAccessRevokedEmail({ to: owner.email });
  } catch (error) {
    ErrorReporter.captureException(error);
  }
}
