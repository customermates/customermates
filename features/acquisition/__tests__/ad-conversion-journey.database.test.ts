import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    DATABASE_URL: process.env.DATABASE_URL,
    BASE_URL: "http://localhost:4000",
    NODE_ENV: "test",
    BETTER_AUTH_SECRET: "journey-secret-journey-secret-journey-secret",
    GOOGLE_ADS_CONVERSION_UPLOAD_ENABLED: true,
    GOOGLE_ADS_CONVERSION_UPLOAD_INGEST: true,
    GOOGLE_ADS_OPERATING_ACCOUNT_ID: "123-456-7890",
    GOOGLE_ADS_SIGNUP_CONVERSION_ACTION_ID: "111",
    GOOGLE_ADS_PAID_CONVERSION_ACTION_ID: "222",
    GOOGLE_DATA_MANAGER_CLIENT_ID: "client-id",
    GOOGLE_DATA_MANAGER_CLIENT_SECRET: "client-secret",
    GOOGLE_DATA_MANAGER_REFRESH_TOKEN: "refresh-token",
  },
}));
vi.mock("@/core/decorators/operator-interactor.decorator", () => ({ OperatorInteractor: () => undefined }));

import type { PublicAdAttributionCookie } from "../ad-attribution.schema";

import { runWithoutTenant } from "@/core/decorators/tenant-context";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createTestWorkspaceRegistration } from "@/tests/helpers/workspace-registration";
import { prisma } from "@/prisma/db";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";
import { PrismaCompanyRepo } from "@/features/company/prisma-company.repository";
import { GetAdConversionExportInteractor } from "@/ee/operator/get/get-ad-conversion-export.interactor";
import { PrismaAdConversionExportRepo } from "@/ee/operator/prisma-ad-conversion-export.repository";
import { googleAdsConversionCsv } from "@/ee/operator/ad-conversion-csv";
import { AdConversionUploader } from "@/ee/operator/ad-conversion-uploader";
import { PrismaAdConversionUploadRepo } from "@/ee/operator/prisma-ad-conversion-upload.repository";
import { SubscriptionStatus } from "@/generated/prisma";
import { AdAttributionCookieRepo } from "../ad-attribution.repo";
import {
  adAttributionSigningSecret,
  decodePublicAdAttributionCookie,
  encodePublicAdAttributionCookie,
} from "../ad-attribution-cookie-codec";
import { registrationAdAttributionFromCookie } from "../ad-click-retention";
import { DecideAdAttributionConsentInteractor } from "../decide-ad-attribution-consent.interactor";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;
const signingSecret = adAttributionSigningSecret("journey-secret-journey-secret-journey-secret") as string;
const companyIds: string[] = [];

const signedCookieJar = () => {
  const jar = { value: undefined as string | undefined };
  const repo = new (class extends AdAttributionCookieRepo {
    readCookie() {
      return Promise.resolve(decodePublicAdAttributionCookie(jar.value, signingSecret));
    }

    writeCookie(value: PublicAdAttributionCookie) {
      jar.value = encodePublicAdAttributionCookie(value, signingSecret) ?? undefined;
      return Promise.resolve(jar.value !== undefined);
    }
  })();
  return { jar, repo };
};

async function landAndDecide(search: string, choice: "allow-attribution" | "necessary-only") {
  const { jar, repo } = signedCookieJar();
  const outcome = await new DecideAdAttributionConsentInteractor(repo).invoke({
    choice,
    visit: { pendingAt: new Date().toISOString(), search },
  });
  if (!outcome.ok) throw new Error("the consent decision failed validation");
  return { jar, decision: outcome.data };
}

async function registerFromCookie(cookieValue: string | undefined) {
  const cookie = decodePublicAdAttributionCookie(cookieValue, signingSecret);
  const owner = await runWithoutTenant(() =>
    createTestWorkspaceRegistration().createCompanyAndUser({
      email: `ad-journey-${randomUUID()}@example.com`,
      firstName: "Ad",
      lastName: "Journey",
      agreeToTerms: true,
      avatarUrl: null,
      adAttribution: cookie ? registrationAdAttributionFromCookie(cookie, new Date()) : [],
    }),
  );
  companyIds.push(owner.companyId);
  return owner;
}

async function becomePaying(companyId: string, lemonSqueezyId: string) {
  return new PrismaCompanyRepo(new PrismaBillingUsageRepo()).writeSubscriptionUnscoped({
    companyId,
    expectedLemonSqueezyId: null,
    lemonSqueezyId,
    status: SubscriptionStatus.active,
    plan: "business",
    quantity: 1,
  });
}

async function replayPaying(companyId: string, lemonSqueezyId: string) {
  return new PrismaCompanyRepo(new PrismaBillingUsageRepo()).writeSubscriptionUnscoped({
    companyId,
    expectedLemonSqueezyId: lemonSqueezyId,
    lemonSqueezyId,
    status: SubscriptionStatus.active,
    plan: "business",
    quantity: 1,
  });
}

const conversionsOf = (companyId: string) =>
  runWithoutTenant(() =>
    prisma.conversionEvent.findMany({
      where: { companyId },
      orderBy: { type: "asc" },
      select: { type: true, occurredAt: true },
    }),
  );

const attributionsOf = (companyId: string) =>
  runWithoutTenant(() =>
    prisma.adAttribution.findMany({
      where: { companyId },
      select: { provider: true, identifierKind: true, identifierValue: true },
    }),
  );

type SentEvent = { destinationReferences: string[]; adIdentifiers: Record<string, string>; transactionId: string };

/** Runs the real upload and ledger against the database for the given workspaces only, with Google replaced. */
async function uploadFor(companyIdsToUpload: string[]) {
  const sent: SentEvent[] = [];
  const exports = new PrismaAdConversionExportRepo();
  const uploader = new AdConversionUploader(
    {
      listAdConversionCandidatesUnscoped: async (version: string) =>
        (await exports.listAdConversionCandidatesUnscoped(version)).filter((row) =>
          companyIdsToUpload.includes(row.companyId),
        ),
    },
    new PrismaAdConversionUploadRepo(),
    {
      accessToken: () => Promise.resolve({ ok: true as const, accessToken: "access-token" }),
      ingest: (body: { events: SentEvent[] }) => {
        sent.push(...body.events);
        return Promise.resolve({ result: "submitted" as const, httpStatus: 200, requestId: `request-${randomUUID()}` });
      },
    },
    { recordAdConversionUploadUnscoped: () => Promise.resolve() },
  );
  const outcome = await runWithoutTenant(() => uploader.upload("operator"));
  if (!outcome.ok) throw new Error("the upload failed validation");
  return { outcome: outcome.data, sent };
}

afterAll(async () => {
  if (companyIds.length === 0) return;
  await runWithoutTenant(async () => {
    await prisma.adConversionUpload.deleteMany({ where: { companyId: { in: companyIds } } });
    await prisma.adAttribution.deleteMany({ where: { companyId: { in: companyIds } } });
    await prisma.conversionEvent.deleteMany({ where: { companyId: { in: companyIds } } });
    await prisma.user.deleteMany({ where: { companyId: { in: companyIds } } });
    await prisma.company.deleteMany({ where: { id: { in: companyIds } } });
  });
});

describeDatabase("consented ad click journey against a real database", { timeout: 120_000 }, () => {
  it("carries one allowed gclid from the landing through signup and first payment into the export", async () => {
    const gclid = `Cj0KJourney_${randomUUID().slice(0, 8)}`;
    const { jar, decision } = await landAndDecide(`?gclid=${gclid}`, "allow-attribution");

    expect(decision).toMatchObject({ advertising: true });
    expect(jar.value).toMatch(/^[A-Za-z0-9_-]+\.[0-9a-f]{64}$/);
    expect(decodePublicAdAttributionCookie(`${jar.value}0`, signingSecret)).toBeNull();
    expect(decodePublicAdAttributionCookie(jar.value, signingSecret)?.clicks).toEqual([
      expect.objectContaining({ provider: "google_ads", kind: "gclid", value: gclid }),
    ]);

    const owner = await registerFromCookie(jar.value);
    expect(await attributionsOf(owner.companyId)).toEqual([
      { provider: "google_ads", identifierKind: "gclid", identifierValue: gclid },
    ]);
    expect((await conversionsOf(owner.companyId)).map((row) => row.type)).toEqual(["signup"]);

    const subscriptionId = `ls-${randomUUID()}`;
    await expect(becomePaying(owner.companyId, subscriptionId)).resolves.toBe(true);
    const afterPayment = await conversionsOf(owner.companyId);
    expect(afterPayment.map((row) => row.type)).toEqual(["signup", "paid"]);

    await expect(replayPaying(owner.companyId, subscriptionId)).resolves.toBe(true);
    await expect(replayPaying(owner.companyId, subscriptionId)).resolves.toBe(true);
    expect(await conversionsOf(owner.companyId)).toEqual(afterPayment);

    const exported = await runWithoutTenant(() =>
      new GetAdConversionExportInteractor(new PrismaAdConversionExportRepo(), {
        recordReadUnscoped: () => Promise.resolve(),
      }).invoke(),
    );
    if (!exported.ok) throw new Error("the export failed");
    const mine = exported.data.rows.filter((row) => row.identifierValue === gclid);
    expect(mine.map((row) => row.conversionType).sort()).toEqual(["paid", "signup"]);
    expect(new Set(mine.map((row) => row.orderId)).size).toBe(2);
    const lines = googleAdsConversionCsv(exported.data)
      .split("\n")
      .filter((line) => line.startsWith(`${gclid},`));
    expect(lines).toHaveLength(2);
    expect(googleAdsConversionCsv(exported.data)).not.toContain(owner.companyId);
  });

  it("writes nothing for a refusal, even after the workspace starts paying", async () => {
    const gclid = `Cj0KRefused_${randomUUID().slice(0, 8)}`;
    const { jar, decision } = await landAndDecide(`?gclid=${gclid}`, "necessary-only");

    expect(decision).toMatchObject({ advertising: false });
    expect(decodePublicAdAttributionCookie(jar.value, signingSecret)?.clicks).toEqual([]);
    expect(Buffer.from((jar.value ?? "").split(".")[0], "base64url").toString("utf8")).not.toContain(gclid);

    const owner = await registerFromCookie(jar.value);
    await becomePaying(owner.companyId, `ls-${randomUUID()}`);
    expect(await attributionsOf(owner.companyId)).toEqual([]);
    expect(await conversionsOf(owner.companyId)).toEqual([]);
  });

  it("keeps and reports only the gclid of a Google landing that also carries a gbraid", async () => {
    const gclid = `Cj0KBoth_${randomUUID().slice(0, 8)}`;
    const gbraid = `0AAABoth${randomUUID().slice(0, 8)}`;
    const { jar } = await landAndDecide(`?gad_source=1&gbraid=${gbraid}&gclid=${gclid}`, "allow-attribution");

    expect(decodePublicAdAttributionCookie(jar.value, signingSecret)?.clicks).toEqual([
      expect.objectContaining({ provider: "google_ads", kind: "gclid", value: gclid }),
    ]);
    expect(Buffer.from((jar.value ?? "").split(".")[0], "base64url").toString("utf8")).not.toContain(gbraid);

    const owner = await registerFromCookie(jar.value);
    await becomePaying(owner.companyId, `ls-${randomUUID()}`);
    expect(await attributionsOf(owner.companyId)).toEqual([
      expect.objectContaining({ identifierKind: "gclid", identifierValue: gclid }),
    ]);
    expect((await conversionsOf(owner.companyId)).map((row) => row.type).sort()).toEqual(["paid", "signup"]);
  });

  it.each(["gbraid", "wbraid"] as const)(
    "uploads a consented visit with only a %s once for the signup and once for the first payment",
    async (kind) => {
      const value = `0AAA${kind}_${randomUUID().slice(0, 8)}`;
      const { jar } = await landAndDecide(`?gad_source=1&${kind}=${value}`, "allow-attribution");
      const owner = await registerFromCookie(jar.value);
      await becomePaying(owner.companyId, `ls-${randomUUID()}`);
      expect(await attributionsOf(owner.companyId)).toEqual([
        { provider: "google_ads", identifierKind: kind, identifierValue: value },
      ]);

      const exported = await runWithoutTenant(() =>
        new GetAdConversionExportInteractor(new PrismaAdConversionExportRepo(), {
          recordReadUnscoped: () => Promise.resolve(),
        }).invoke(),
      );
      if (!exported.ok) throw new Error("the export failed");
      const listed = exported.data.rows.filter((row) => row.identifierValue === value);
      expect(listed.map((row) => [row.identifierKind, row.conversionType]).sort()).toEqual([
        [kind, "paid"],
        [kind, "signup"],
      ]);

      const first = await uploadFor([owner.companyId]);
      expect(first.outcome).toMatchObject({ status: "sent", mode: "ingest", eligibleCount: 2 });
      expect(first.sent.map((event) => [event.destinationReferences[0], event.adIdentifiers]).sort()).toEqual([
        ["paid", { [kind]: value }],
        ["signup", { [kind]: value }],
      ]);
      expect(first.sent.map((event) => event.transactionId).sort()).toEqual(listed.map((row) => row.orderId).sort());
      const ledger = await runWithoutTenant(() =>
        prisma.adConversionUpload.findMany({
          where: { companyId: owner.companyId, mode: "ingest" },
          select: { conversionType: true, status: true },
          orderBy: { conversionType: "asc" },
        }),
      );
      expect(ledger).toEqual([
        { conversionType: "signup", status: "submitted" },
        { conversionType: "paid", status: "submitted" },
      ]);

      const second = await uploadFor([owner.companyId]);
      expect(second.outcome).toMatchObject({ status: "nothingToSend", eligibleCount: 2, alreadyReportedCount: 2 });
      expect(second.sent).toEqual([]);
    },
  );

  it("still uploads a gclid visit under gclid", async () => {
    const gclid = `Cj0KUpload_${randomUUID().slice(0, 8)}`;
    const { jar } = await landAndDecide(`?gclid=${gclid}`, "allow-attribution");
    const owner = await registerFromCookie(jar.value);

    const { outcome, sent } = await uploadFor([owner.companyId]);

    expect(outcome).toMatchObject({ status: "sent", eligibleCount: 1 });
    expect(sent.map((event) => [event.destinationReferences[0], event.adIdentifiers])).toEqual([["signup", { gclid }]]);
  });

  it("writes nothing for a landing that carries click identifiers of two platforms", async () => {
    const { jar } = await landAndDecide(
      `?gclid=Cj0KTwo_${randomUUID().slice(0, 8)}&oppref=opaque-${randomUUID().slice(0, 8)}`,
      "allow-attribution",
    );

    expect(decodePublicAdAttributionCookie(jar.value, signingSecret)?.clicks).toEqual([]);

    const owner = await registerFromCookie(jar.value);
    await becomePaying(owner.companyId, `ls-${randomUUID()}`);
    expect(await attributionsOf(owner.companyId)).toEqual([]);
    expect(await conversionsOf(owner.companyId)).toEqual([]);
  });
});
