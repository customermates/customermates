import type { EmailService } from "@/features/email/email.service";
import type { Redirect } from "@/core/auth/auth-outcome";
import type { MagicLinkSignup } from "./magic-link-signup";
import type { McpCodeBinding } from "./mcp-authorization-code";
import type { PendingSignup } from "./pending-signup-codec";

import { createHash } from "node:crypto";

import React from "react";
import { z } from "zod";
import { APIError } from "better-auth";
import { API_KEY_ERROR_CODES } from "@better-auth/api-key";
import { nanoid } from "nanoid";
import { cookies, headers } from "next/headers";
import { getTranslations } from "next-intl/server";

import * as ErrorReporter from "@/core/observability/server";

import AccountAccessRevoked from "@/components/emails/account-access-revoked";
import ResetPassword from "@/components/emails/reset-password";
import VerifyEmail from "@/components/emails/verify-email";
import MagicLinkEmail from "@/components/emails/magic-link";
import NewUserNotification from "@/components/emails/new-user-notification";
import { DEFAULT_EMAIL_LAYOUT_COPY, getEmailLayoutCopy } from "@/components/emails/base/email-layout-copy";
import {
  apiKeyRequestsNamed,
  auth,
  bindApiKeyToCompany,
  countApiKeyRequest,
  deleteApiKeyUnscoped,
  deleteApiKeysForIdentities,
  issueExpiringApiKey,
  revokeApiKeysNamed,
  revokeMembershipCredentials,
  revokeOauthClientTokens,
} from "./better-auth";
import { getTransactionClient } from "@/core/decorators/transaction-context";
import { prisma } from "@/prisma/db";
import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { redirectTo } from "@/core/auth/auth-outcome";
import {
  approveMcpAuthorizationCodeValue,
  mcpAuthorizationCodeOwnerField,
  mcpAuthorizationCodeWorkspaceIdentifier,
  parseMcpCodeBinding,
  mcpResourceWorkspaceOf,
  withMcpResourceWorkspace,
} from "./mcp-authorization-code";
import { workspaceEntryHref } from "@/core/navigation/workspace-paths";
import { requestedWorkspaceSlug } from "@/core/navigation/workspace-request-header";
import { SESSION_HINT_COOKIE_NAME } from "./session-hint";
import {
  forgetPendingSignup,
  PENDING_SIGNUP_MAX_AGE_SECONDS,
  pendingSignup,
  rememberPendingSignup,
} from "./pending-signup";
import { currentMcpWorkspace } from "./mcp-workspace-context";
import { isUsableMcpRedirectUri } from "./mcp-redirect-uri";
import { unwindFailure } from "@/core/validation/failure-unwind";
import { eventVia, type EventVia } from "@/core/types/event-via";
import {
  parseAgentJobCredentialMetadata,
  type AgentJobCredentialMarker,
} from "@/features/agent-runners/agent-job-credential-marker";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { PASSWORD_GUESSABLE_CODE, PASSWORD_INVALID_CODE } from "@/core/auth/password-guard";
import { env } from "@/env";
import { DEFAULT_LOCALE } from "@/i18n/locale-registry";
import { isCompanySignup, type NewWorkspaceSignup } from "@/features/acquisition/new-workspace-signup";
import { isTestEmail } from "@/features/acquisition/test-email";
import { getRequestAppLocale } from "@/i18n/request-app-locale";
import {
  DISPOSABLE_EMAIL_CODE,
  MAGIC_LINK_LIMIT_WINDOW_MS,
  MAGIC_LINK_RATE_LIMITED_CODE,
  MAGIC_LINK_REQUESTS_PER_HOUR,
  magicLinkIssuedIdentifier,
} from "./magic-link-limit";
import {
  PASSWORD_RESET_LIMIT_WINDOW_MS,
  PASSWORD_RESET_RATE_LIMITED_CODE,
  PASSWORD_RESET_REQUESTS_PER_HOUR,
  SIGN_IN_FAILURES_PER_WINDOW,
  SIGN_IN_FAILURE_WINDOW_MS,
  SIGN_IN_RATE_LIMITED_CODE,
  passwordResetRequestedIdentifier,
  signInFailureIdentifier,
} from "./sign-in-attempt-limit";
import { withClientAddressHeader } from "@/core/network/client-address";
import {
  EMAIL_CODE_EXPIRES_IN_MINUTES,
  EMAIL_CODE_LIMIT_WINDOW_MS,
  EMAIL_CODE_SENDS_PER_HOUR,
  emailCodeSentIdentifier,
  type EmailCodeFailure,
  type VerifyEmailCodeResult,
} from "./email-code";

const EMAIL_CODE_FAILURES: Record<string, EmailCodeFailure> = {
  INVALID_OTP: "invalid",
  OTP_EXPIRED: "expired",
  TOO_MANY_ATTEMPTS: "tooManyAttempts",
};

type MagicLinkRefusal = CustomErrorCode.magicLinkRateLimited | CustomErrorCode.disposableEmail;

type AuthUser = {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
};
type AuthResult = { ok: true; user: AuthUser } | { ok: false; error: CustomErrorCode };

type Session = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;
export type InteractiveSession = Session;
export type AuthenticatedSession = Pick<Session, "session" | "user">;
export type CredentialWorkspace =
  | { kind: "integration"; companyId: string | null; accountWide?: true }
  | { kind: "session"; sessionId: string; workspaceSlug: string | null };
export type AgentJobApiKey = AgentJobCredentialMarker & { keyId: string; companyId: string | null };
export type McpCredentialWorkspace = {
  credential: "apiKey" | "bearer";
  email: string;
  companyId: string | null;
  accountWide: boolean;
  agentJobKey: AgentJobApiKey | null;
};
type CreateApiKeyError =
  | CustomErrorCode.apiKeyMinExpiration
  | CustomErrorCode.apiKeyMaxExpiration
  | CustomErrorCode.apiKeyNameLength;
type CreatedApiKey = Awaited<ReturnType<typeof auth.api.createApiKey>>;
type CreateApiKeyResult = { ok: true; data: CreatedApiKey } | { ok: false; error: CreateApiKeyError };

type McpConsentValue = {
  clientId: string;
  redirectURI: string;
  scope: string[] | string;
  userId: string;
  requireConsent?: boolean;
  state?: string | null;
};

const MCP_CODE_WORKSPACE_TTL_MS = 10 * 60 * 1000;
const MCP_CONFIRMATION_TOKEN_IDENTIFIER = "mcp-directory-confirmation-used";

const UsedMcpRefreshTokenSchema = z.object({ userId: z.string(), clientId: z.string() });

function usedMcpRefreshTokenIdentifier(refreshToken: string): string {
  return `mcp-refresh-used:${createHash("sha256").update(refreshToken).digest("hex")}`;
}

async function requestHeaders(): Promise<Headers> {
  return withClientAddressHeader(new Headers(await headers()));
}

export class AuthService {
  constructor(private emailService: EmailService) {}

  async deleteVerificationsForEmails(emails: string[]): Promise<void> {
    await (getTransactionClient<typeof prisma>() ?? prisma).authVerification.deleteMany({
      where: { identifier: { in: emails, mode: "insensitive" } },
    });
  }

  deleteApiKeysForIdentities(identityIds: string[]): Promise<void> {
    return deleteApiKeysForIdentities(identityIds);
  }

  async revokeOauthConsents(userId: string): Promise<number> {
    const consents = await prisma.oauthConsent.deleteMany({ where: { userId } });
    return consents.count;
  }

  async revokeMcpAuthorizationCodes(userId: string): Promise<void> {
    await prisma.authVerification.deleteMany({
      where: { value: { contains: mcpAuthorizationCodeOwnerField(userId) } },
    });
  }

  async revokeOauthClientAccess(args: { authUserId: string; clientId: string }): Promise<number> {
    const tokens = await revokeOauthClientTokens(args);
    await prisma.oauthConsent.deleteMany({ where: { userId: args.authUserId, clientId: args.clientId } });

    return tokens;
  }

  async getSession() {
    const headersList = await headers();

    if (!this.hasAuthToken(headersList)) return null;

    if (this.hasBearerToken(headersList)) {
      try {
        return await this.resolveMcpBearerSession(headersList);
      } catch {
        return null;
      }
    }

    try {
      return await auth.api.getSession({ headers: headersList });
    } catch {
      return null;
    }
  }

  async getInteractiveSession(): Promise<InteractiveSession | null> {
    const headersList = await headers();
    if (headersList.has("x-api-key") || this.hasBearerToken(headersList)) return null;
    const hasSessionCookie =
      this.hasCookie(headersList, "app.session_token") || this.hasCookie(headersList, "__Secure-app.session_token");
    if (!hasSessionCookie) return null;

    try {
      return await auth.api.getSession({ headers: headersList });
    } catch {
      return null;
    }
  }

  async getAccountSession(): Promise<AuthenticatedSession | null> {
    if ((await headers()).has("x-api-key")) return null;
    return this.getSession();
  }

  async getCredentialWorkspace(session: AuthenticatedSession, headersList?: Headers): Promise<CredentialWorkspace> {
    const requestHeaders = headersList ?? (await headers());

    if (requestHeaders.has("x-api-key")) {
      const key = await prisma.apikey.findUnique({
        where: { id: session.session.id },
        select: { referenceId: true, companyId: true },
      });
      return { kind: "integration", companyId: key?.referenceId === session.user.id ? key.companyId : null };
    }

    if (this.hasBearerToken(requestHeaders)) {
      const token = await prisma.oauthAccessToken.findUnique({
        where: { accessToken: session.session.token },
        select: { userId: true, companyId: true, accountWide: true },
      });
      if (token?.userId !== session.user.id) return { kind: "integration", companyId: null };
      if (!token.accountWide) return { kind: "integration", companyId: token.companyId };
      return {
        kind: "integration",
        companyId: currentMcpWorkspace()?.companyId ?? token.companyId,
        accountWide: true,
      };
    }

    return {
      kind: "session",
      sessionId: session.session.id,
      workspaceSlug: requestedWorkspaceSlug(requestHeaders),
    };
  }

  async getCredentialVia(session: AuthenticatedSession, headersList?: Headers): Promise<EventVia | null> {
    const requestHeaders = headersList ?? (await headers());

    if (requestHeaders.has("x-api-key")) {
      const key = await prisma.apikey.findUnique({
        where: { id: session.session.id },
        select: { name: true, referenceId: true },
      });
      return key?.referenceId === session.user.id ? eventVia("apiKey", key.name) : null;
    }

    if (this.hasBearerToken(requestHeaders)) {
      const token = await prisma.oauthAccessToken.findUnique({
        where: { accessToken: session.session.token },
        select: { userId: true, oauthapplication: { select: { name: true } } },
      });
      return token?.userId === session.user.id ? eventVia("oauthApplication", token.oauthapplication.name) : null;
    }

    return null;
  }

  async getAgentJobApiKey(session: AuthenticatedSession, headersList?: Headers): Promise<AgentJobApiKey | null> {
    const requestHeaders = headersList ?? (await headers());
    if (!requestHeaders.has("x-api-key")) return null;

    const key = await prisma.apikey.findUnique({
      where: { id: session.session.id },
      select: { id: true, referenceId: true, companyId: true, metadata: true },
    });
    if (!key || key.referenceId !== session.user.id) return null;
    const marker = parseAgentJobCredentialMetadata(key.metadata);
    return marker ? { ...marker, keyId: key.id, companyId: key.companyId } : null;
  }

  async revokeMembershipCredentials(authUserId: string, companyId: string): Promise<number> {
    return revokeMembershipCredentials(authUserId, companyId);
  }

  async createExpiringApiKey(args: {
    ownerEmail: string;
    companyId: string;
    name: string;
    expiresAt: Date;
    metadata?: string;
  }): Promise<{ id: string; key: string } | null> {
    const identity = await runWithoutTenant(() =>
      prisma.authUser.findFirst({ where: { email: args.ownerEmail.toLowerCase() }, select: { id: true } }),
    );
    if (!identity) return null;
    return issueExpiringApiKey({
      authUserId: identity.id,
      companyId: args.companyId,
      name: args.name,
      expiresAt: args.expiresAt,
      ...(args.metadata === undefined ? {} : { metadata: args.metadata }),
    });
  }

  revokeApiKeysNamed(companyId: string, name: string): Promise<number> {
    return revokeApiKeysNamed(companyId, name);
  }

  apiKeyRequestsNamed(companyId: string, name: string): Promise<number> {
    return apiKeyRequestsNamed(companyId, name);
  }

  countApiKeyRequest(keyId: string, limit: number): Promise<boolean> {
    return countApiKeyRequest(keyId, limit);
  }

  async signInWithEmail(args: {
    email: string;
    password: string;
    rememberMe: boolean;
    callbackURL?: string;
  }): Promise<AuthResult | Redirect> {
    try {
      const res = await auth.api.signInEmail({
        headers: await requestHeaders(),
        body: {
          email: args.email,
          password: args.password,
          rememberMe: args.rememberMe,
          ...(args.callbackURL ? { callbackURL: args.callbackURL } : {}),
        },
      });

      await forgetPendingSignup();
      return { ok: true, user: res.user } as const;
    } catch (error) {
      const redirect = this.redirectFromError(error);
      if (redirect) return redirect;

      return this.handleError(error);
    }
  }

  async registerWithEmail(args: {
    email: string;
    name: string;
    password: string;
    callbackURL?: string;
  }): Promise<AuthResult> {
    try {
      const res = await auth.api.signUpEmail({
        headers: await requestHeaders(),
        body: args,
      });

      return { ok: true, user: res.user } as const;
    } catch (error) {
      return this.handleError(error);
    }
  }

  async recordUsedMcpRefreshToken(args: {
    refreshToken: string;
    userId: string;
    clientId: string;
    expiresAt: Date;
  }): Promise<void> {
    await prisma.authVerification.create({
      data: {
        id: crypto.randomUUID(),
        identifier: usedMcpRefreshTokenIdentifier(args.refreshToken),
        value: JSON.stringify({ userId: args.userId, clientId: args.clientId }),
        expiresAt: args.expiresAt,
      },
    });
  }

  async findUsedMcpRefreshToken(refreshToken: string): Promise<{ userId: string; clientId: string } | null> {
    const row = await prisma.authVerification.findFirst({
      where: { identifier: usedMcpRefreshTokenIdentifier(refreshToken), expiresAt: { gt: new Date() } },
      select: { value: true },
    });
    if (!row) return null;
    const parsed = UsedMcpRefreshTokenSchema.safeParse(JSON.parse(row.value));
    return parsed.success ? parsed.data : null;
  }

  async signInAttemptsExhausted(email: string, now = new Date()): Promise<boolean> {
    const failures = await prisma.authVerification.count({
      where: {
        identifier: signInFailureIdentifier(email),
        createdAt: { gt: new Date(now.getTime() - SIGN_IN_FAILURE_WINDOW_MS) },
      },
    });
    return failures >= SIGN_IN_FAILURES_PER_WINDOW;
  }

  async recordSignInFailure(email: string, now = new Date()): Promise<void> {
    const identifier = signInFailureIdentifier(email);
    await prisma.authVerification.deleteMany({ where: { identifier, expiresAt: { lt: now } } });
    await prisma.authVerification.create({
      data: {
        id: crypto.randomUUID(),
        identifier,
        value: "",
        expiresAt: new Date(now.getTime() + SIGN_IN_FAILURE_WINDOW_MS),
      },
    });
  }

  async clearSignInFailures(email: string): Promise<void> {
    await prisma.authVerification.deleteMany({ where: { identifier: signInFailureIdentifier(email) } });
  }

  async recordPasswordResetRequested(email: string, now = new Date()): Promise<boolean> {
    const identifier = passwordResetRequestedIdentifier(email);
    await prisma.authVerification.create({
      data: {
        id: crypto.randomUUID(),
        identifier,
        value: "",
        expiresAt: new Date(now.getTime() + PASSWORD_RESET_LIMIT_WINDOW_MS),
      },
    });
    const requested = await prisma.authVerification.count({
      where: { identifier, createdAt: { gt: new Date(now.getTime() - PASSWORD_RESET_LIMIT_WINDOW_MS) } },
    });
    return requested <= PASSWORD_RESET_REQUESTS_PER_HOUR;
  }

  async requestPasswordReset(email: string, redirectTo = "/auth/reset-password"): Promise<void> {
    try {
      await auth.api.requestPasswordReset({
        headers: await requestHeaders(),
        body: { email, redirectTo },
      });
    } catch (error) {
      if (error instanceof APIError && error.body?.code === PASSWORD_RESET_RATE_LIMITED_CODE) return;
      throw error;
    }
  }

  async requestMagicLink(args: {
    email: string;
    callbackURL?: string;
    errorCallbackURL?: string;
    signup?: MagicLinkSignup;
  }): Promise<{ ok: true } | { ok: false; error: MagicLinkRefusal }> {
    try {
      await auth.api.signInMagicLink({
        headers: await requestHeaders(),
        body: {
          email: args.email,
          name: args.email,
          ...(args.callbackURL ? { callbackURL: args.callbackURL } : {}),
          ...(args.errorCallbackURL ? { errorCallbackURL: args.errorCallbackURL } : {}),
          ...(args.signup ? { metadata: args.signup } : {}),
        },
      });
      return { ok: true };
    } catch (error) {
      const code = error instanceof APIError ? error.body?.code : undefined;
      if (code === MAGIC_LINK_RATE_LIMITED_CODE) return { ok: false, error: CustomErrorCode.magicLinkRateLimited };
      if (code === DISPOSABLE_EMAIL_CODE) return { ok: false, error: CustomErrorCode.disposableEmail };
      throw error;
    }
  }

  async recordMagicLinkIssued(email: string, now = new Date()): Promise<boolean> {
    const identifier = magicLinkIssuedIdentifier(email);
    await prisma.authVerification.create({
      data: {
        id: crypto.randomUUID(),
        identifier,
        value: "",
        expiresAt: new Date(now.getTime() + MAGIC_LINK_LIMIT_WINDOW_MS),
      },
    });
    const issued = await prisma.authVerification.count({
      where: { identifier, createdAt: { gt: new Date(now.getTime() - MAGIC_LINK_LIMIT_WINDOW_MS) } },
    });
    return issued <= MAGIC_LINK_REQUESTS_PER_HOUR;
  }

  async sendMagicLinkEmail(args: { to: string; url: string }): Promise<void> {
    const t = await getTranslations();
    const locale = await getRequestAppLocale();
    const layoutCopy = await getEmailLayoutCopy(locale);

    const sent = await this.emailService.send({
      to: args.to,
      subject: t("MagicLinkEmail.subject"),
      react: React.createElement(MagicLinkEmail, {
        locale,
        layoutCopy,
        url: args.url,
        subject: t("MagicLinkEmail.subject"),
        intro: t("MagicLinkEmail.intro"),
        cta: t("MagicLinkEmail.cta"),
        expiry: t("MagicLinkEmail.expiry"),
        fallback: t("MagicLinkEmail.fallback"),
        securityNotice: t("MagicLinkEmail.securityNotice"),
      }),
    });

    if (!sent) throw new Error("The sign-in link email was rejected by the mail provider");
  }

  async resetPassword(args: { newPassword: string; token: string }): Promise<void> {
    await auth.api.resetPassword({ headers: await requestHeaders(), body: args });
  }

  async sendVerificationCode(email: string): Promise<"sent" | "rateLimited"> {
    if (!(await this.recordVerificationCodeSent(email))) return "rateLimited";

    await auth.api.sendVerificationOTP({ body: { email, type: "email-verification" } });
    return "sent";
  }

  async recordVerificationCodeSent(email: string, now = new Date()): Promise<boolean> {
    const identifier = emailCodeSentIdentifier(email);
    await prisma.authVerification.create({
      data: {
        id: crypto.randomUUID(),
        identifier,
        value: "",
        expiresAt: new Date(now.getTime() + EMAIL_CODE_LIMIT_WINDOW_MS),
      },
    });
    const sent = await prisma.authVerification.count({
      where: { identifier, createdAt: { gt: new Date(now.getTime() - EMAIL_CODE_LIMIT_WINDOW_MS) } },
    });
    return sent <= EMAIL_CODE_SENDS_PER_HOUR;
  }

  async verifyEmailCode(email: string, code: string): Promise<VerifyEmailCodeResult> {
    try {
      await auth.api.verifyEmailOTP({ headers: await requestHeaders(), body: { email, otp: code } });
      return { ok: true };
    } catch (error) {
      const failure = error instanceof APIError ? EMAIL_CODE_FAILURES[String(error.body?.code)] : undefined;
      if (failure) return { ok: false, error: failure };
      throw error;
    }
  }

  async isEmailPendingVerification(email: string): Promise<boolean> {
    const authUser = await runWithoutTenant(() =>
      prisma.authUser.findFirst({ where: { email: email.toLowerCase() }, select: { emailVerified: true } }),
    );

    return authUser !== null && !authUser.emailVerified;
  }

  async authUserExists(authUserId: string): Promise<boolean> {
    const authUser = await runWithoutTenant(() =>
      prisma.authUser.findUnique({ where: { id: authUserId }, select: { id: true } }),
    );
    return authUser !== null;
  }

  async sendPendingSignupCode(signup: PendingSignup): Promise<"sent" | "rateLimited"> {
    if (await this.isFreshPendingSignup(signup)) return this.sendVerificationCode(signup.email);
    if (!(await this.recordVerificationCodeSent(signup.email))) return "rateLimited";

    try {
      await this.requestMagicLink({
        email: signup.email,
        callbackURL: signup.callbackURL,
        errorCallbackURL: "/auth/signin",
      });
    } catch (error) {
      ErrorReporter.captureException(error);
    }
    return "sent";
  }

  async isFreshPendingSignup({ email, authUserId }: PendingSignup, now = new Date()): Promise<boolean> {
    const authUser = await runWithoutTenant(() =>
      prisma.authUser.findFirst({
        where: {
          id: authUserId,
          email: email.toLowerCase(),
          emailVerified: false,
          createdAt: { gt: new Date(now.getTime() - PENDING_SIGNUP_MAX_AGE_SECONDS * 1000) },
        },
        select: { id: true },
      }),
    );
    return authUser !== null;
  }

  async rememberPendingSignup(signup: PendingSignup): Promise<void> {
    const email = signup.email.trim().toLowerCase();
    const remembered = await pendingSignup();
    const authUserId =
      remembered?.email === email && (await this.isFreshPendingSignup(remembered))
        ? remembered.authUserId
        : signup.authUserId;

    await rememberPendingSignup({ ...signup, email, authUserId });
  }

  pendingSignup(): Promise<PendingSignup | null> {
    return pendingSignup();
  }

  forgetPendingSignup(): Promise<void> {
    return forgetPendingSignup();
  }

  writesCodesToTheLog(): boolean {
    return this.isSelfHostedWithoutEmail();
  }

  private isSelfHostedWithoutEmail(): boolean {
    return env.APP_MODE === "self-hosted" && !this.emailService.isConfigured();
  }

  async sendVerificationCodeEmail(args: { to: string; code: string }): Promise<void> {
    if (this.writesCodesToTheLog()) {
      this.emailService.logUnsentConfirmationCode({ ...args, minutes: EMAIL_CODE_EXPIRES_IN_MINUTES });
      return;
    }

    const t = await getTranslations();
    const locale = await getRequestAppLocale();
    const layoutCopy = await getEmailLayoutCopy(locale);
    const subject = t("VerifyEmail.subject", { code: args.code });

    const sent = await this.emailService.send({
      to: args.to,
      subject,
      kind: "verification-code",
      subjectIsPrivate: true,
      react: React.createElement(VerifyEmail, {
        locale,
        layoutCopy,
        code: args.code,
        subject,
        title: t("VerifyEmail.title"),
        intro: t("VerifyEmail.intro"),
        expiry: t("VerifyEmail.expiry", { minutes: EMAIL_CODE_EXPIRES_IN_MINUTES }),
        securityNotice: t("VerifyEmail.securityNotice"),
      }),
    });

    if (!sent) throw new Error("The verification email was rejected by the mail provider");
  }

  async sendAccountAccessRevokedEmail(args: { to: string }): Promise<void> {
    const t = await getTranslations();
    const locale = await getRequestAppLocale();
    const layoutCopy = await getEmailLayoutCopy(locale);

    await this.emailService.send({
      to: args.to,
      subject: t("AccountAccessRevoked.subject"),
      react: React.createElement(AccountAccessRevoked, {
        locale,
        layoutCopy,
        greeting: t("AccountAccessRevoked.greeting"),
        body: t("AccountAccessRevoked.body"),
        cta: t("AccountAccessRevoked.cta"),
        signoff: t("AccountAccessRevoked.signoff"),
        subject: t("AccountAccessRevoked.subject"),
        title: t("AccountAccessRevoked.title"),
      }),
    });
  }

  async sendResetPasswordEmail(args: { to: string; url: string }): Promise<void> {
    const t = await getTranslations();
    const locale = await getRequestAppLocale();
    const layoutCopy = await getEmailLayoutCopy(locale);

    await this.emailService.send({
      to: args.to,
      subject: t("ResetPassword.subject"),
      react: React.createElement(ResetPassword, {
        locale,
        layoutCopy,
        url: args.url,
        subject: t("ResetPassword.subject"),
        intro: t("ResetPassword.intro"),
        cta: t("ResetPassword.cta"),
        fallback: t("ResetPassword.fallback"),
        securityNotice: t("ResetPassword.securityNotice"),
      }),
    });
  }

  async continueWithSocials(args: {
    provider: "google" | "microsoft";
    callbackURL?: string;
    errorCallbackURL?: string;
    signupLastPage?: string | null;
    signupCampaign?: string | null;
  }) {
    const requestHeaders = await headers();
    const requestOrigin = requestHeaders.get("origin") ?? env.BASE_URL;
    const request = new Request(new URL("/api/auth/sign-in/social", requestOrigin), {
      method: "POST",
      headers: requestHeaders,
    });

    const res = await auth.api.signInSocial({
      request,
      headers: requestHeaders,
      asResponse: false,
      body: {
        provider: args.provider,
        callbackURL: args.callbackURL ?? "/",
        errorCallbackURL: args.errorCallbackURL ?? "/auth/signin",
        ...(args.signupLastPage || args.signupCampaign
          ? {
              additionalData: {
                ...(args.signupLastPage ? { signupLastPage: args.signupLastPage } : {}),
                ...(args.signupCampaign ? { signupCampaign: args.signupCampaign } : {}),
              },
            }
          : {}),
      },
    });

    return res;
  }

  async signOut(): Promise<void> {
    try {
      await auth.api.signOut({ headers: await requestHeaders() });
    } finally {
      (await cookies()).delete(SESSION_HINT_COOKIE_NAME);
      await forgetPendingSignup();
    }
  }

  async sendNewUserNotificationEmail(args: {
    email: string;
    name: string;
    provider?: string;
    signup?: NewWorkspaceSignup;
  }): Promise<void> {
    if (this.isSelfHostedWithoutEmail()) return;

    const { email, name, provider, signup } = args;
    const company = signup ? isCompanySignup(signup) : false;
    const subject = company ? "New Company Signup" : "New User Registration";
    const whoRegistered =
      env.APP_MODE === "cloud"
        ? { usersHref: `${env.BASE_URL}${workspaceEntryHref("/operator/users")}` }
        : { user: { email, name } };
    await this.emailService.send({
      to: env.RESEND_OPERATOR_EMAIL,
      subject: isTestEmail(email) ? `Test: ${subject}` : subject,
      react: React.createElement(NewUserNotification, {
        layoutCopy: DEFAULT_EMAIL_LAYOUT_COPY,
        locale: DEFAULT_LOCALE,
        provider,
        signup,
        company,
        ...whoRegistered,
      }),
    });
  }

  async createApiKey(args: { name: string; expiresIn?: number; companyId: string }): Promise<CreateApiKeyResult> {
    const { companyId, ...body } = args;
    try {
      const data = await auth.api.createApiKey({
        body,
        headers: await headers(),
      });

      const bound = await bindApiKeyToCompany(data.id, data.referenceId, companyId);
      if (!bound || !(await this.getSession())) {
        await deleteApiKeyUnscoped(data.id);
        throw new Error("API key could not be bound to its workspace");
      }

      return { ok: true, data };
    } catch (error) {
      if (error instanceof APIError && error.body?.code === API_KEY_ERROR_CODES.EXPIRES_IN_IS_TOO_SMALL.code)
        return { ok: false, error: CustomErrorCode.apiKeyMinExpiration };
      if (error instanceof APIError && error.body?.code === API_KEY_ERROR_CODES.EXPIRES_IN_IS_TOO_LARGE.code)
        return { ok: false, error: CustomErrorCode.apiKeyMaxExpiration };
      if (error instanceof APIError && error.body?.code === API_KEY_ERROR_CODES.INVALID_NAME_LENGTH.code)
        return { ok: false, error: CustomErrorCode.apiKeyNameLength };

      throw error;
    }
  }

  async deleteApiKey(keyId: string, companyId: string): Promise<boolean> {
    const key = await prisma.apikey.findUnique({ where: { id: keyId }, select: { companyId: true } });
    if (!key || key.companyId !== companyId) return false;

    await auth.api.deleteApiKey({
      body: { keyId },
      headers: await requestHeaders(),
    });
    return true;
  }

  async listApiKeys(companyId: string) {
    const result = await auth.api.listApiKeys({
      headers: await requestHeaders(),
    });
    const ids = result.apiKeys.map((key) => key.id);
    const bound = ids.length
      ? await prisma.apikey.findMany({ where: { id: { in: ids }, companyId }, select: { id: true } })
      : [];
    const boundIds = new Set(bound.map((key) => key.id));
    return result.apiKeys.filter(
      (key) => boundIds.has(key.id) && parseAgentJobCredentialMetadata(key.metadata) === null,
    );
  }

  async getMcpConsentPrompt(args: {
    consentCode: string;
    clientId: string;
  }): Promise<{ clientName: string; scopes: string[]; redirectHost: string; workspaceId: string | null } | null> {
    const resolved = await this.resolvePendingConsent(args.consentCode);
    if (!resolved) return null;
    if (resolved.value.clientId !== args.clientId) return null;

    const application = await prisma.oauthApplication.findUnique({ where: { clientId: resolved.value.clientId } });
    if (!application) return null;

    return {
      clientName: application.name,
      scopes: this.consentScopeList(resolved.value.scope),
      redirectHost: this.redirectHost(resolved.value.redirectURI),
      workspaceId: mcpResourceWorkspaceOf(resolved.value),
    };
  }

  async getMcpConsentWorkspace(consentCode: string): Promise<string | null> {
    const resolved = await this.resolvePendingConsent(consentCode);
    return resolved ? mcpResourceWorkspaceOf(resolved.value) : null;
  }

  async bindMcpAuthorizationResource(consentCode: string, companyId: string): Promise<void> {
    const verification = await prisma.authVerification.findFirst({ where: { identifier: consentCode } });
    const value = verification ? this.parseConsentValue(verification.value) : null;
    if (!verification || !value) throw new Error("The MCP authorization request could not be bound to its workspace");

    await prisma.authVerification.update({
      where: { id: verification.id },
      data: { value: JSON.stringify(withMcpResourceWorkspace(value, companyId)) },
    });
  }

  async consumeMcpConfirmationToken(tokenId: string, expiresAt: Date, now = new Date()): Promise<boolean> {
    await prisma.authVerification.deleteMany({
      where: { identifier: MCP_CONFIRMATION_TOKEN_IDENTIFIER, expiresAt: { lt: now } },
    });
    try {
      await prisma.authVerification.create({
        data: {
          id: `${MCP_CONFIRMATION_TOKEN_IDENTIFIER}:${tokenId}`,
          identifier: MCP_CONFIRMATION_TOKEN_IDENTIFIER,
          value: "",
          expiresAt,
        },
      });
      return true;
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "P2002") return false;
      throw error;
    }
  }

  async decideMcpConsent(args: {
    consentCode: string;
    accept: boolean;
    companyId: string | null;
    accountWide: boolean;
    visitorSessionId?: string | null;
  }): Promise<{ redirectURI: string } | null> {
    const resolved = await this.resolvePendingConsent(args.consentCode);
    if (!resolved) return null;

    const { verification, value } = resolved;
    if (!isUsableMcpRedirectUri(value.redirectURI)) {
      await prisma.authVerification.delete({ where: { id: verification.id } });
      throw unwindFailure(CustomErrorCode.mcpRedirectUriUnusable);
    }

    const redirectUrl = new URL(value.redirectURI);
    const resourceCompanyId = mcpResourceWorkspaceOf(value);
    const bindable = args.accountWide ? resourceCompanyId === null : args.companyId !== null;

    if (!args.accept || !bindable || (resourceCompanyId !== null && resourceCompanyId !== args.companyId)) {
      await prisma.authVerification.delete({ where: { id: verification.id } });
      redirectUrl.searchParams.set("error", "access_denied");
      if (value.state) redirectUrl.searchParams.set("state", value.state);

      return { redirectURI: redirectUrl.toString() };
    }

    const code = nanoid(32);
    const scopes = this.consentScopeList(value.scope).join(" ");

    await prisma.authVerification.update({
      where: { id: verification.id },
      data: { identifier: code, value: JSON.stringify(approveMcpAuthorizationCodeValue(value)) },
    });
    await prisma.authVerification.create({
      data: {
        id: crypto.randomUUID(),
        identifier: mcpAuthorizationCodeWorkspaceIdentifier(code),
        value: JSON.stringify({
          userId: value.userId,
          companyId: args.companyId,
          accountWide: args.accountWide,
          ...(args.visitorSessionId ? { visitorSessionId: args.visitorSessionId } : {}),
        }),
        expiresAt: new Date(Date.now() + MCP_CODE_WORKSPACE_TTL_MS),
      },
    });

    await prisma.oauthConsent.upsert({
      where: { userId_clientId: { userId: value.userId, clientId: value.clientId } },
      create: { id: crypto.randomUUID(), userId: value.userId, clientId: value.clientId, scopes, consentGiven: true },
      update: { scopes, consentGiven: true },
    });

    redirectUrl.searchParams.set("code", code);
    if (value.state) redirectUrl.searchParams.set("state", value.state);

    return { redirectURI: redirectUrl.toString() };
  }

  async consumeMcpAuthorizationCodeWorkspace(code: string): Promise<McpCodeBinding | null> {
    const identifier = mcpAuthorizationCodeWorkspaceIdentifier(code);
    const binding = await prisma.authVerification.findFirst({ where: { identifier } });
    if (!binding) return null;

    await prisma.authVerification.deleteMany({ where: { identifier } });
    if (binding.expiresAt.getTime() <= Date.now()) return null;
    return parseMcpCodeBinding(binding.value);
  }

  private handleError(source: unknown): AuthResult {
    const ERROR_MAP: Record<string, CustomErrorCode> = {
      EMAIL_NOT_VERIFIED: CustomErrorCode.emailNotVerified,
      INVALID_EMAIL_OR_PASSWORD: CustomErrorCode.invalidCredentials,
      PASSWORD_TOO_SHORT: CustomErrorCode.passwordInvalid,
      PASSWORD_TOO_LONG: CustomErrorCode.passwordInvalid,
      [PASSWORD_INVALID_CODE]: CustomErrorCode.passwordInvalid,
      [PASSWORD_GUESSABLE_CODE]: CustomErrorCode.passwordGuessable,
      USER_NOT_FOUND: CustomErrorCode.invalidCredentials,
      USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: CustomErrorCode.emailAlreadyExists,
      [SIGN_IN_RATE_LIMITED_CODE]: CustomErrorCode.signInRateLimited,
      GENERIC: CustomErrorCode.generic,
    };

    const error =
      source instanceof APIError && source.body?.code
        ? (ERROR_MAP[source.body?.code] ?? CustomErrorCode.generic)
        : CustomErrorCode.generic;

    return { ok: false, error } as const;
  }

  private hasAuthToken(headersList: Headers): boolean {
    const cookieHeader = headersList.get("cookie") ?? "";
    const hasSessionCookie = cookieHeader.includes("app.session_token=");
    const hasApiKey = headersList.has("x-api-key");

    return hasSessionCookie || hasApiKey || this.hasBearerToken(headersList);
  }

  private hasCookie(headersList: Headers, name: string): boolean {
    return (headersList.get("cookie") ?? "").split(";").some((part) => {
      const separator = part.indexOf("=");
      return separator > 0 && part.slice(0, separator).trim() === name;
    });
  }

  private hasBearerToken(headersList: Headers): boolean {
    return (headersList.get("authorization") ?? "").toLowerCase().startsWith("bearer ");
  }

  async isIntegrationCredentialRequest(): Promise<boolean> {
    const headersList = await headers();
    return headersList.has("x-api-key") || this.hasBearerToken(headersList);
  }

  async isMcpApiKeyValid(headersList: Headers): Promise<boolean> {
    const key = headersList.get("x-api-key");
    if (!key) return false;
    try {
      return (await auth.api.getSession({ headers: new Headers({ "x-api-key": key }) })) !== null;
    } catch {
      return false;
    }
  }

  async isMcpBearerValid(headersList: Headers): Promise<boolean> {
    try {
      return (await this.resolveMcpBearerSession(headersList)) !== null;
    } catch {
      return false;
    }
  }

  async getMcpCredential(): Promise<McpCredentialWorkspace | null> {
    return this.resolveMcpCredentialWorkspace(await headers());
  }

  async resolveMcpCredentialWorkspace(headersList: Headers): Promise<McpCredentialWorkspace | null> {
    const key = headersList.get("x-api-key");
    try {
      const session = key
        ? await auth.api.getSession({ headers: new Headers({ "x-api-key": key }) })
        : await this.resolveMcpBearerSession(headersList);
      if (!session) return null;

      const binding = await this.getCredentialWorkspace(session, headersList);
      return {
        credential: key ? "apiKey" : "bearer",
        email: session.user.email,
        companyId: binding.kind === "integration" ? binding.companyId : null,
        accountWide: binding.kind === "integration" && binding.accountWide === true,
        agentJobKey: key ? await this.getAgentJobApiKey(session, headersList) : null,
      };
    } catch {
      return null;
    }
  }

  private async resolveMcpBearerSession(headersList: Headers): Promise<Session | null> {
    const token = await auth.api.getMcpSession({ headers: headersList });

    if (!token) return null;
    if (new Date(token.accessTokenExpiresAt).getTime() <= Date.now()) return null;

    const userId = token.userId;
    if (!userId) return null;

    const authUser = await runWithoutTenant(() => prisma.authUser.findUnique({ where: { id: userId } }));
    if (!authUser) return null;

    return {
      session: {
        id: token.accessToken,
        token: token.accessToken,
        userId: authUser.id,
        expiresAt: new Date(token.accessTokenExpiresAt),
        createdAt: authUser.createdAt,
        updatedAt: authUser.updatedAt,
        ipAddress: null,
        userAgent: null,
      },
      user: {
        id: authUser.id,
        email: authUser.email,
        name: authUser.name,
        emailVerified: authUser.emailVerified,
        image: authUser.image,
        companyId: authUser.companyId,
        createdAt: authUser.createdAt,
        updatedAt: authUser.updatedAt,
      },
    } as Session;
  }

  private async resolvePendingConsent(
    consentCode: string,
  ): Promise<{ verification: { id: string }; value: McpConsentValue } | null> {
    const session = await this.getSession();
    if (!session) return null;

    const verification = await prisma.authVerification.findFirst({ where: { identifier: consentCode } });
    if (!verification) return null;

    const value = this.parseConsentValue(verification.value);
    if (!value) return null;
    if (value.userId !== session.user.id) return null;
    if (!value.requireConsent) return null;

    if (verification.expiresAt.getTime() <= Date.now()) {
      await prisma.authVerification.delete({ where: { id: verification.id } });
      return null;
    }

    return { verification, value };
  }

  private parseConsentValue(raw: string): McpConsentValue | null {
    try {
      const parsed = JSON.parse(raw);
      if (
        typeof parsed?.userId !== "string" ||
        typeof parsed?.clientId !== "string" ||
        typeof parsed?.redirectURI !== "string"
      )
        return null;

      return parsed as McpConsentValue;
    } catch {
      return null;
    }
  }

  private consentScopeList(scope: string[] | string): string[] {
    if (Array.isArray(scope)) return scope.filter(Boolean);

    return String(scope ?? "")
      .split(" ")
      .filter(Boolean);
  }

  private redirectHost(redirectURI: string): string {
    try {
      return new URL(redirectURI).host;
    } catch {
      return redirectURI;
    }
  }

  private redirectFromError(error: unknown): Redirect | null {
    if (!(error instanceof APIError)) return null;

    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode !== 302) return null;

    const headersValue = (error as { headers?: Headers | Record<string, string> }).headers;
    const location = headersValue ? new Headers(headersValue).get("location") : null;
    if (!location) return null;

    return redirectTo(location);
  }
}
