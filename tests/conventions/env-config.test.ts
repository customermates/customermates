import { readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  frameAncestorsPolicy,
  resolveAppMode,
  resolveAuthAllowedHosts,
  resolveBaseUrl,
  resolveOperatorEmail,
  resolveOptionalBigInt,
  resolveSwitch,
  resolveVercelBranchOrigin,
} from "@/core/config/environment";
import { resolveRequestOrigin } from "@/core/config/request-origin";
import { CONFIRMATION_CODE_LOG_COMMAND } from "@/features/auth/email-code";
import { CONTENT_LOCALES } from "@/i18n/locale-registry";

import { REPO_ROOT, walkFiles } from "./walk";

const GENERIC_HEADER_SOURCE =
  '"/:path((?!api/(?:w/[^/]+/)?(?:v1/files/[^/]+/content|messaging/attachments/[^/]+/[^/]+)$).*)"';

const previewEnvironment = {
  NODE_ENV: "production",
  VERCEL: "1",
  VERCEL_ENV: "preview",
  VERCEL_TARGET_ENV: "preview",
  VERCEL_BRANCH_URL: "customermates-git-feat-inbox-customermates.vercel.app",
  VERCEL_PROJECT_PRODUCTION_URL: "customermates.com",
  VERCEL_URL: "customermates-a1b2c3-customermates.vercel.app",
};

describe("environment configuration", () => {
  it.each(["self-hosted", "cloud", "demo"] as const)("accepts the %s application mode", (mode) => {
    expect(resolveAppMode({ APP_MODE: mode })).toBe(mode);
  });

  it.each([undefined, "", " ", "production", "preview"])("rejects the %s application mode", (mode) => {
    expect(() => resolveAppMode({ APP_MODE: mode })).toThrow(/APP_MODE/);
  });

  it("reads the sender address from RESEND_OPERATOR_EMAIL and falls back to the former RESEND_FROM_EMAIL", () => {
    expect(
      resolveOperatorEmail({ RESEND_OPERATOR_EMAIL: "mail@example.com", RESEND_FROM_EMAIL: "old@example.com" }),
    ).toBe("mail@example.com");
    expect(resolveOperatorEmail({ RESEND_FROM_EMAIL: " old@example.com " })).toBe("old@example.com");
    expect(resolveOperatorEmail({ RESEND_OPERATOR_EMAIL: " ", RESEND_FROM_EMAIL: "old@example.com" })).toBe(
      "old@example.com",
    );
    expect(resolveOperatorEmail({})).toBe("");
  });

  it("uses localhost only for local development or a self-hosted image build", () => {
    expect(resolveBaseUrl({ NODE_ENV: "development" })).toBe("http://localhost:4000");
    expect(resolveBaseUrl({ NODE_ENV: "production", APP_MODE: "self-hosted" })).toBe("http://localhost:4000");
    expect(() => resolveBaseUrl({ NODE_ENV: "production" })).toThrow("must be configured in production");
    expect(() => resolveBaseUrl({ VERCEL: "1", VERCEL_ENV: "development" })).toThrow(
      "must be configured for this Vercel environment",
    );
  });

  it("keeps explicit Production and Demo origins", () => {
    expect(
      resolveBaseUrl({
        ...previewEnvironment,
        VERCEL_ENV: "production",
        BASE_URL: "https://customermates.com",
      }),
    ).toBe("https://customermates.com");
    expect(
      resolveBaseUrl({
        ...previewEnvironment,
        VERCEL_TARGET_ENV: "demo",
        BASE_URL: "https://demo.customermates.com",
      }),
    ).toBe("https://demo.customermates.com");
    expect(() => resolveBaseUrl({ ...previewEnvironment, VERCEL_TARGET_ENV: "demo" })).toThrow(
      "BASE_URL must be configured for the custom Vercel environment demo",
    );
  });

  it("derives generic Preview from its stable validated branch URL", () => {
    expect(resolveBaseUrl(previewEnvironment)).toBe("https://customermates-git-feat-inbox-customermates.vercel.app");
    expect(resolveVercelBranchOrigin(previewEnvironment)).toBe(
      "https://customermates-git-feat-inbox-customermates.vercel.app",
    );
    expect(
      resolveVercelBranchOrigin({
        ...previewEnvironment,
        VERCEL_ENV: "production",
      }),
    ).toBeUndefined();
    expect(() => resolveBaseUrl({ ...previewEnvironment, VERCEL_BRANCH_URL: undefined })).toThrow(
      "VERCEL_BRANCH_URL must be configured",
    );
    expect(() =>
      resolveBaseUrl({
        ...previewEnvironment,
        VERCEL_BRANCH_URL: "https://example.vercel.app",
      }),
    ).toThrow("must be a hostname without a protocol");
    expect(() =>
      resolveBaseUrl({
        ...previewEnvironment,
        VERCEL_BRANCH_URL: "preview.example.com",
      }),
    ).toThrow("must be a vercel.app hostname");
    expect(() =>
      resolveBaseUrl({
        ...previewEnvironment,
        VERCEL_BRANCH_URL: "example.vercel.app/path",
      }),
    ).toThrow("must be an origin");
  });

  it("allows the Vercel production domain, its vanity subdomains, and project-specific aliases", () => {
    const baseUrl = resolveBaseUrl(previewEnvironment);
    const allowedHosts = resolveAuthAllowedHosts(previewEnvironment, baseUrl);

    expect(allowedHosts).toEqual(
      expect.arrayContaining([
        "customermates.com",
        "*.customermates.com",
        "customermates-git-feat-inbox-customermates.vercel.app",
        "customermates-a1b2c3-customermates.vercel.app",
      ]),
    );
    expect(allowedHosts).not.toContain("*.vercel.app");
  });

  it("keeps live-data credentials ephemeral and restores fail-closed", () => {
    const template = readFileSync(new URL("../../.env.cloud.template", import.meta.url), "utf8");
    const useLiveData = readFileSync(new URL("../../scripts/use-live-data.sh", import.meta.url), "utf8");

    expect(template).not.toContain("DATABASE_URL_PROD");
    expect(template).not.toContain("DATABASE_DIRECT_URL_PROD");
    expect(useLiveData).not.toContain("DATABASE_URL_PROD");
    expect(useLiveData).not.toContain("DATABASE_DIRECT_URL_PROD");
    expect(useLiveData).toContain('read -r -s -p "Paste the Production direct database URL (input hidden): "');
    expect(useLiveData).toContain("SHOW server_version_num");
    expect(useLiveData).toContain("PostgreSQL client preflight failed");
    expect(useLiveData).toContain("PGOPTIONS='-c default_transaction_read_only=on' pg_dump \"$production_url\"");
    expect(useLiveData).toContain('pg_restore --list "$archive"');
    expect(useLiveData).toContain("dropdb --if-exists --force");
    expect(useLiveData.indexOf("SHOW server_version_num")).toBeLessThan(
      useLiveData.indexOf("PGOPTIONS='-c default_transaction_read_only=on' pg_dump"),
    );
    expect(useLiveData.indexOf("PostgreSQL client preflight failed")).toBeLessThan(
      useLiveData.indexOf("dropdb --if-exists --force"),
    );
    expect(useLiveData.indexOf('pg_restore --list "$archive"')).toBeLessThan(
      useLiveData.indexOf("dropdb --if-exists --force"),
    );
    expect(useLiveData).toContain("--exit-on-error");
    expect(useLiveData).toContain("FROM pg_extension e");
    expect(useLiveData).toContain("CREATE EXTENSION IF NOT EXISTS");
    expect(useLiveData).toContain('--use-list "$restore_list"');
    expect(useLiveData.indexOf("FROM pg_extension e")).toBeLessThan(
      useLiveData.indexOf("PGOPTIONS='-c default_transaction_read_only=on' pg_dump"),
    );
    expect(useLiveData).toContain('SET "enabled" = false');
    expect(useLiveData).not.toContain("dumps/");
  });

  it("keeps the origin of a branch domain in redirects of a Preview", () => {
    const baseUrl = resolveBaseUrl(previewEnvironment);
    const allowedHosts = resolveAuthAllowedHosts(previewEnvironment, baseUrl);

    for (const origin of [
      "https://feat-inbox.customermates.com",
      "https://customermates-a1b2c3-customermates.vercel.app",
    ])
      expect(resolveRequestOrigin(`${origin}/en/dashboard`, allowedHosts, baseUrl)).toBe(origin);
    expect(resolveRequestOrigin("https://attacker.example/en/dashboard", allowedHosts, baseUrl)).toBe(baseUrl);
  });

  it("allows only Production and its branch domains to frame Demo builds", () => {
    const config = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
    const policy = readFileSync(new URL("../../core/config/environment.ts", import.meta.url), "utf8");
    expect(config).toContain("frameAncestorsPolicy(env.APP_MODE)");
    expect(frameAncestorsPolicy("demo")).toBe(
      "frame-ancestors 'self' https://customermates.com https://*.customermates.com",
    );
    expect(frameAncestorsPolicy("cloud")).toBe("frame-ancestors 'self'");
    expect(frameAncestorsPolicy("self-hosted")).toBe("frame-ancestors 'self'");
    for (const source of [config, policy]) {
      expect(source).not.toContain("test.customermates.com");
      expect(source).not.toContain("frame-ancestors *");
      expect(source).not.toContain("*.vercel.app");
    }
  });

  it("tells browsers not to sniff content types on every route", () => {
    const config = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
    const fileHeaders = readFileSync(
      new URL("../../features/record-files/record-file-response.ts", import.meta.url),
      "utf8",
    );
    const pageRule = config.slice(config.indexOf(GENERIC_HEADER_SOURCE));
    const pageHeaders = pageRule.slice(0, pageRule.indexOf("},\n      {"));
    expect(pageHeaders).toContain('{ key: "X-Content-Type-Options", value: "nosniff" }');
    expect(fileHeaders).toContain('"x-content-type-options": "nosniff"');
  });

  it("leaves record files and message attachments their own policy so inline images stay sandboxed and PDFs keep the viewer", () => {
    const config = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
    const headers = readFileSync(
      new URL("../../features/record-files/record-file-response.ts", import.meta.url),
      "utf8",
    );
    const di = readFileSync(new URL("../../core/di.ts", import.meta.url), "utf8");
    expect(config).toContain(GENERIC_HEADER_SOURCE);
    expect(config).not.toContain('source: "/:path*"');
    expect(headers).toContain(
      'file.inline && file.mimeType !== "application/pdf" ? `sandbox; ${file.frameAncestors}` : file.frameAncestors',
    );
    expect(di).toContain("frameAncestorsPolicy(env.APP_MODE)");
  });

  it("uses the Better Auth host allowlist and dedicated OAuth proxy secret", () => {
    const authConfig = readFileSync(new URL("../../features/auth/better-auth.ts", import.meta.url), "utf8");
    const invitationRoute = readFileSync(
      new URL("../../app/[locale]/(public)/invitation/[token]/route.ts", import.meta.url),
      "utf8",
    );

    expect(authConfig).toContain("allowedHosts: env.AUTH_ALLOWED_HOSTS");
    expect(authConfig).toContain("fallback: env.BASE_URL");
    expect(authConfig).toContain(
      'const baseUrlProtocol = new URL(env.BASE_URL).protocol === "https:" ? "https" : "http"',
    );
    expect(authConfig).toContain("protocol: baseUrlProtocol");
    expect(authConfig).toContain('useSecureCookies: baseUrlProtocol === "https"');
    expect(authConfig).not.toContain('protocol: "auto"');
    expect(authConfig).not.toContain("AUTH_USE_SECURE_COOKIES");
    expect(invitationRoute).toContain("resolveRequestOrigin(request.url, env.AUTH_ALLOWED_HOSTS, env.BASE_URL)");
    expect(invitationRoute).toContain("getOpenInvitationInteractor().invoke({ token })");
    const openInvitation = readFileSync(
      new URL("../../features/company/open-invitation.interactor.ts", import.meta.url),
      "utf8",
    );
    expect(openInvitation).toContain("this.onboardingIntentService.issueInvitation(data.token, result.data.expiresAt)");
    expect(invitationRoute).toContain("response.cookies.delete(INVITE_TOKEN_COOKIE_NAME)");
    expect(authConfig).toContain("productionURL: env.OAUTH_PROXY_URL");
    expect(authConfig).toContain("secret: env.OAUTH_PROXY_SECRET");
    expect(authConfig).not.toContain("currentURL:");
    expect(authConfig).not.toContain("*.vercel.app");
  });
});

const capture = vi.hoisted(() => vi.fn());
vi.mock("@/core/observability/browser", () => ({ captureException: capture }));
vi.mock("@/env", () => {
  throw new Error("client instrumentation imported the server environment");
});

describe("client instrumentation", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  it("does not evaluate server-only application configuration", async () => {
    vi.stubEnv("APP_MODE", "");
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "off");
    await expect(import("@/instrumentation-client")).resolves.toBeDefined();
  });
  it("keeps uncaught transport interruptions and genuine client defects", async () => {
    const listeners = new Map<string, (event: { error: Error }) => void>();
    vi.stubGlobal("window", {
      addEventListener: (type: string, callback: (event: { error: Error }) => void) => listeners.set(type, callback),
    });
    await import("@/instrumentation-client");
    const transport = new TypeError("Failed to fetch");
    const defect = new TypeError("Cannot read properties of undefined");
    listeners.get("error")?.({ error: transport });
    listeners.get("error")?.({ error: defect });
    expect(capture).toHaveBeenCalledWith(transport, expect.any(Object));
    expect(capture).toHaveBeenCalledWith(defect, expect.any(Object));
  });
});

describe("hosted-AI control configuration", () => {
  it("reads an unset monthly spend cap as no cap, which refuses hosted-AI spend rather than permitting it", () => {
    for (const absent of [undefined, "", "   "])
      expect(resolveOptionalBigInt("HOSTED_AI_MONTHLY_SPEND_CAP_MICROCENTS", absent)).toBeNull();

    expect(resolveOptionalBigInt("HOSTED_AI_MONTHLY_SPEND_CAP_MICROCENTS", "0")).toBe(0n);
    expect(resolveOptionalBigInt("HOSTED_AI_MONTHLY_SPEND_CAP_MICROCENTS", " 50000000 ")).toBe(50_000_000n);
  });

  it("refuses a spend cap that is not a whole number of microcents instead of coercing it", () => {
    for (const invalid of ["-1", "1.5", "1e6", "50_000", "fifty"])
      expect(() => resolveOptionalBigInt("HOSTED_AI_MONTHLY_SPEND_CAP_MICROCENTS", invalid)).toThrow(
        /whole number of microcents/,
      );
  });

  it("ships hosted Mate's docs re-rank and web search on, with no switch to leave them off", () => {
    const template = readFileSync(new URL("../../.env.cloud.template", import.meta.url), "utf8");

    expect(template).not.toMatch(/AGENT_DOCS_RERANK|AGENT_WEB_SEARCH/);
  });
});

describe("on and off switches", () => {
  const envSource = readFileSync(new URL("../../env.ts", import.meta.url), "utf8");

  it("reads every switch as a boolean value, so a value of false never switches anything on", () => {
    expect(envSource).not.toMatch(/Boolean\(\s*process\.env\./u);
    expect(envSource).toMatch(
      /AGENT_CHAT_DISABLED: resolveSwitch\(\s*"AGENT_CHAT_DISABLED",\s*process\.env\.AGENT_CHAT_DISABLED,?\s*\)/u,
    );
  });

  it("keeps the ways older instances switch the assistant off working", () => {
    for (const on of ["true", "TRUE", "1", "yes", " On "]) expect(resolveSwitch("AGENT_CHAT_DISABLED", on)).toBe(true);
    for (const off of [undefined, "", "false", "False", "0", "no", "off"])
      expect(resolveSwitch("AGENT_CHAT_DISABLED", off)).toBe(false);
    expect(() => resolveSwitch("AGENT_CHAT_DISABLED", "maybe")).toThrow(/"true" or "false"/);
  });
});

describe("webhook destination configuration", () => {
  const envSource = readFileSync(new URL("../../env.ts", import.meta.url), "utf8");
  const cloudTemplate = readFileSync(new URL("../../.env.cloud.template", import.meta.url), "utf8");
  const selfHostTemplate = readFileSync(new URL("../../.env.selfhost.template", import.meta.url), "utf8");
  const compose = readFileSync(new URL("../../docker-compose.yml", import.meta.url), "utf8");

  it.each(["WEBHOOK_ALLOW_PRIVATE_DESTINATIONS", "WEBHOOK_BLOCK_PRIVATE_DESTINATIONS"])(
    "parses %s as a strict boolean",
    (name) => {
      expect(envSource).toMatch(
        new RegExp(`${name}: resolveStrictBoolean\\(\\s*"${name}",\\s*process\\.env\\.${name},`, "u"),
      );
    },
  );

  it("keeps private webhook destinations refused in the cloud template", () => {
    expect(cloudTemplate).toMatch(/^WEBHOOK_ALLOW_PRIVATE_DESTINATIONS="false"$/mu);
    expect(cloudTemplate).not.toMatch(/^WEBHOOK_BLOCK_PRIVATE_DESTINATIONS=/mu);
  });

  it("offers the self-hosted opt-in block without enabling it and passes it to the app", () => {
    expect(selfHostTemplate).toMatch(/^# WEBHOOK_BLOCK_PRIVATE_DESTINATIONS=true$/mu);
    expect(selfHostTemplate).not.toMatch(/^WEBHOOK_ALLOW_PRIVATE_DESTINATIONS=/mu);
    expect(compose).toContain("WEBHOOK_BLOCK_PRIVATE_DESTINATIONS: ${WEBHOOK_BLOCK_PRIVATE_DESTINATIONS:-}");
  });
});

describe("self-hosted configuration", () => {
  const template = readFileSync(new URL("../../.env.selfhost.template", import.meta.url), "utf8");
  const compose = readFileSync(new URL("../../docker-compose.yml", import.meta.url), "utf8");
  const setupScript = readFileSync(new URL("../../scripts/selfhost-setup.sh", import.meta.url), "utf8");
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  const templateVariables = [...template.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gmu)].map((match) => match[1]);
  const activeTemplateVariables = [...template.matchAll(/^([A-Z][A-Z0-9_]*)=/gmu)].map((match) => match[1]);

  it("hands every variable the template offers to Compose, including the optional sign-in providers", () => {
    expect(templateVariables).toEqual(
      expect.arrayContaining([
        "GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_SECRET",
        "AZURE_AD_CLIENT_ID",
        "AZURE_AD_CLIENT_SECRET",
      ]),
    );

    for (const name of templateVariables) {
      expect(compose, `${name} is offered by .env.selfhost.template`).toMatch(
        new RegExp(`\\$\\{${name}(?::-[^}]*)?\\}|^\\s+${name}:`, "mu"),
      );
    }
  });

  // The list in the docs left out four settings the template offers: the proxy hops, the heap and the background limits.
  it("lists every variable the template offers in the docs of every language", () => {
    for (const locale of CONTENT_LOCALES) {
      const docs = readFileSync(join(REPO_ROOT, "content", "docs", locale, "self-hosting.mdx"), "utf8");
      const section = docs.slice(docs.indexOf("[#env-values]"), docs.indexOf("[#base-url]"));
      const missing = templateVariables.filter((name) => !name.startsWith("S3_") && !section.includes(`\`${name}\``));

      expect(missing, `${locale} self-hosting docs`).toEqual([]);
      expect(section, `${locale} self-hosting docs`).toContain("`S3_`");
    }
  });

  // With fixed names a second instance on the same machine stopped with "The container name is already in use" and the
  // advice to remove the first one.
  it("names the containers after the Compose project, so instances in two folders run side by side", () => {
    const names = [...compose.matchAll(/^\s+container_name: (\S+)$/gmu)].map((match) => match[1]);

    expect(names).toEqual([
      "${COMPOSE_PROJECT_NAME:-customermates}-postgres",
      "${COMPOSE_PROJECT_NAME:-customermates}-app",
    ]);
  });

  // The Postgres workflow world defaults to 50 concurrent steps on a pool of 10 connections; on a small server a
  // burst of background work (or the open runs resumed after a restart) then exhausted memory.
  it("limits concurrent background steps and sizes their pool for a small server", () => {
    expect(compose).toMatch(/^\s+WORKFLOW_POSTGRES_WORKER_CONCURRENCY: \$\{WORKFLOW_POSTGRES_WORKER_CONCURRENCY:-8\}$/mu);
    expect(compose).toMatch(/^\s+WORKFLOW_POSTGRES_MAX_POOL_SIZE: \$\{WORKFLOW_POSTGRES_MAX_POOL_SIZE:-10\}$/mu);
    expect(compose).toMatch(/^\s+NODE_HEAP_MB: \$\{NODE_HEAP_MB:-\}$/mu);
    for (const name of ["WORKFLOW_POSTGRES_WORKER_CONCURRENCY", "WORKFLOW_POSTGRES_MAX_POOL_SIZE", "NODE_HEAP_MB"]) {
      expect(templateVariables).toContain(name);
      expect(activeTemplateVariables).not.toContain(name);
    }
  });

  it("hands the cron secret to the app so a self-hosted instance can run its scheduled jobs", () => {
    expect(templateVariables).toContain("CRON_SECRET");
    expect(activeTemplateVariables).not.toContain("CRON_SECRET");
    expect(compose).toMatch(/^\s+CRON_SECRET: \$\{CRON_SECRET:-\}$/mu);
  });

  it("offers the key for stored provider keys without setting it, hands it to the app and documents it", () => {
    const cloudTemplate = readFileSync(new URL("../../.env.cloud.template", import.meta.url), "utf8");

    expect(templateVariables).toContain("SECRET_BOX_KEY");
    expect(activeTemplateVariables).not.toContain("SECRET_BOX_KEY");
    expect(cloudTemplate).toMatch(/^# SECRET_BOX_KEY=/mu);
    expect(compose).toMatch(/^\s+SECRET_BOX_KEY: \$\{SECRET_BOX_KEY:-\}$/mu);
    for (const locale of CONTENT_LOCALES) {
      const docs = readFileSync(join(REPO_ROOT, "content", "docs", locale, "self-hosting.mdx"), "utf8");
      expect(docs, `${locale} self-hosting docs`).toContain("- `SECRET_BOX_KEY`");
      expect(docs, `${locale} self-hosting docs`).toContain("openssl rand -base64 32");
    }
  });

  it("publishes the app port on loopback unless the operator names another address, and documents the opt-out", () => {
    const mappings = [...compose.matchAll(/^\s+- "([^"]*):4000"$/gmu)].map((match) => match[1]);

    expect(mappings).toEqual(["${APP_BIND_ADDRESS:-127.0.0.1}:${APP_PORT:-4000}"]);
    expect(templateVariables).toContain("APP_BIND_ADDRESS");
    expect(activeTemplateVariables).not.toContain("APP_BIND_ADDRESS");
    expect(readme).toContain("APP_BIND_ADDRESS=0.0.0.0");
    for (const locale of CONTENT_LOCALES) {
      const docs = readFileSync(join(REPO_ROOT, "content", "docs", locale, "self-hosting.mdx"), "utf8");
      expect(docs, `${locale} self-hosting docs`).toContain("- `APP_BIND_ADDRESS`");
      expect(docs, `${locale} self-hosting docs`).toContain("`APP_BIND_ADDRESS=0.0.0.0` ");
      expect(docs, `${locale} self-hosting docs`).toContain("`TRUSTED_PROXY_HOPS=0`");
      expect(docs, `${locale} self-hosting docs`).not.toContain('"127.0.0.1:${APP_PORT:-4000}:4000"');
    }
  });

  it("requires only variables the template sets during setup", () => {
    const required = /REQUIRED_VARS=\(([^)]*)\)/u.exec(setupScript)?.[1].trim().split(/\s+/u) ?? [];

    expect(required.length).toBeGreaterThan(0);
    for (const name of required) expect(activeTemplateVariables, `${name} is required at setup`).toContain(name);
  });

  // The script stopped with "RESEND_API_KEY is required" although the template leaves the key empty for a first try.
  it("runs the setup script with the untouched template and says where the confirmation code is without a mail key", () => {
    const required = /REQUIRED_VARS=\(([^)]*)\)/u.exec(setupScript)?.[1].trim().split(/\s+/u) ?? [];
    const generated = /^for VAR in ([A-Z_ ]+); do$/mu.exec(setupScript)?.[1].split(" ") ?? [];
    const emptyInTemplate = [...template.matchAll(/^([A-Z][A-Z0-9_]*)=$/gmu)].map((match) => match[1]);

    expect(emptyInTemplate).toContain("RESEND_API_KEY");
    expect(required.filter((name) => emptyInTemplate.includes(name) && !generated.includes(name))).toEqual([]);
    expect(setupScript).toContain('MAIL_KEY="${RESEND_API_KEY:-}"');
    expect(setupScript).toContain('if [ -z "$MAIL_KEY" ]; then');
  });

  it("gives the same command for the confirmation code in the app, the template, the script and the docs", () => {
    const emailService = readFileSync(new URL("../../features/email/email.service.ts", import.meta.url), "utf8");
    const searched = /grep "([^"]+)"/u.exec(CONFIRMATION_CODE_LOG_COMMAND)?.[1] ?? "";

    expect(searched).not.toBe("");
    expect(emailService).toContain(`${searched} for `);
    for (const text of [template, setupScript, readme]) expect(text).toContain(CONFIRMATION_CODE_LOG_COMMAND);
    for (const locale of CONTENT_LOCALES) {
      const docs = readFileSync(join(REPO_ROOT, "content", "docs", locale, "self-hosting.mdx"), "utf8");
      expect(docs, `${locale} self-hosting docs`).toContain(CONFIRMATION_CODE_LOG_COMMAND);
    }
  });

  it("tells operators to apply .env changes with up and derives the protocol from BASE_URL", () => {
    expect(readme).not.toContain("docker compose restart");
    expect(readme).toMatch(/docker compose up -d\s+# apply \.env changes/u);
    expect(readme).not.toContain("forwards `X-Forwarded-Proto`");
    expect(readme).toContain("The proxy must pass on the original `Host` header");
  });

  it("applies .env changes in every self-host helper script by recreating the app", () => {
    const scripts = walkFiles(join(REPO_ROOT, "scripts"), (path) => /selfhost-[\w-]+\.sh$/u.test(path));

    expect(scripts.length).toBeGreaterThan(0);
    for (const path of scripts) expect(readFileSync(path, "utf8"), path).not.toMatch(/docker compose restart/u);
    expect(readFileSync(join(REPO_ROOT, "scripts", "selfhost-restart.sh"), "utf8")).toContain(
      "docker compose up -d --no-deps --force-recreate app",
    );
  });

  it("updates like the documented update: a database backup first, then every image pulled and recreated", () => {
    const update = readFileSync(join(REPO_ROOT, "scripts", "selfhost-update.sh"), "utf8");
    const backup = update.indexOf("pg_dump");

    expect(backup).toBeGreaterThan(-1);
    expect(update.indexOf("docker compose pull\n")).toBeGreaterThan(backup);
    expect(update).toContain("docker compose up -d\n");
    expect(update).not.toMatch(/docker compose (?:pull|run|up -d)\b[^\n]*\bapp\b/u);
  });

  it("keeps the update script's database backups out of Git and the Docker build context", () => {
    const update = readFileSync(join(REPO_ROOT, "scripts", "selfhost-update.sh"), "utf8");
    const directory = /^BACKUP="([\w-]+)\//mu.exec(update)?.[1];
    const lines = (file: string) =>
      readFileSync(join(REPO_ROOT, file), "utf8")
        .split("\n")
        .map((line) => line.trim());

    expect(directory).toBe("backups");
    expect(update.indexOf("umask 077\n")).toBeGreaterThan(-1);
    expect(update.indexOf("umask 077\n")).toBeLessThan(update.indexOf("pg_dump"));
    expect(update).toContain("chmod 700 backups\n");
    expect(lines(".gitignore")).toContain(`/${directory}/`);
    expect(lines(".dockerignore")).toContain(directory);
  });

  it("names every self-host helper script in the self-hosting docs", () => {
    const scripts = walkFiles(join(REPO_ROOT, "scripts"), (path) => /selfhost-[\w-]+\.sh$/u.test(path)).map(
      (path) => `scripts/${basename(path)}`,
    );

    for (const locale of CONTENT_LOCALES) {
      const docs = readFileSync(join(REPO_ROOT, "content", "docs", locale, "self-hosting.mdx"), "utf8");
      expect(
        scripts.filter((script) => !docs.includes(`\`${script}\``)),
        locale,
      ).toEqual([]);
    }
  });

  it("sends operators to sign-up and names the provider buttons each auth page shows", () => {
    const locale = readFileSync(new URL("../../i18n/locales/en.json", import.meta.url), "utf8");
    const messages = JSON.parse(locale) as Record<string, Record<string, string>>;
    const label = (namespace: string) => messages[namespace].buttonLabel.replace("{provider}", "Google / Microsoft");

    expect(readme).toContain("open `<BASE_URL>/auth/signup`");
    expect(setupScript).toContain("Open ${BASE_URL}/auth/signup");
    expect(template).toContain(`"${label("SignInForm")}" on sign-in`);
    expect(template).toContain(`"${label("SignUpForm")}" on sign-up`);
  });

  it("describes the two Compose services and the curl setup the same way in all public content", () => {
    const services = [...compose.matchAll(/^ {2}([a-z][\w-]*):\s*$/gmu)]
      .map((match) => match[1])
      .filter((name) => name !== "postgres-data");
    const stale =
      /\b(?:three|3|drei)\s+(?:containers?|services|Container|Dienste)\b|\bwebhook[ -]worker\)|\b(?:is|ist)\s+`git clone`/iu;
    const offenders = walkFiles(join(REPO_ROOT, "content"), (path) => path.endsWith(".mdx"))
      .filter((path) => stale.test(readFileSync(path, "utf8")))
      .map((path) => relative(REPO_ROOT, path));

    expect(services).toEqual(["postgres", "app"]);
    expect(offenders).toEqual([]);
  });
});
