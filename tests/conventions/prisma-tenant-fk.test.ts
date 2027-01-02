import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { REPO_ROOT } from "./walk";

const TENANT_FK_ALLOWLIST = new Set([
  "Company",
  "AuthSession",
  "AuthAccount",
  "AuthVerification",
  "OauthApplication",
  "OauthConsent",
  "Passkey",
  "PasskeySession",
  "OperatorAuditEvent",
  "DocsChunk",
  "DocsSection",
  "PostalCode",
  "PostalCodeCountry",
  "HostedAiPlatformUsage",
  "HostedAiPlatformReservation",
]);

const TENANT_KEY_EXCEPTIONS = new Map([
  ["AuthUser", "the login's companyId remembers its last-used workspace; the login outlives every workspace"],
  ["BillingUsageInterval", "the billing usage history outlives a deleted workspace, so it has no foreign key"],
  ["BillingUsageWorkspace", "the billing usage history outlives a deleted workspace, so it has no foreign key"],
  ["MessagingInboundEvent", "a provider webhook event is stored before the workspace it belongs to is known"],
]);

type PrismaModel = {
  name: string;
  line: number;
  hasCompanyId: boolean;
  companyIdRelation: boolean;
  companyIdLeadingKey: boolean;
};

const COMPANY_ID_FIELD = /^\s+companyId\s/;
const COMPANY_ID_RELATION = /@relation\([^)]*\bfields:\s*\[[^\]]*\bcompanyId\b/;
const COMPANY_ID_FIELD_KEY = /@(?:id|unique)\b/;
const COMPANY_ID_LEADING_BLOCK_KEY = /^\s+@@(?:id|unique|index)\(\s*(?:fields:\s*)?\[\s*companyId\b/;

function collectModels() {
  const text = readFileSync(join(REPO_ROOT, "prisma", "schema.prisma"), "utf8");
  const models: PrismaModel[] = [];
  let current: PrismaModel | null = null;
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const header = /^model (\w+) \{/.exec(line);
    if (header) {
      current = {
        name: header[1],
        line: index + 1,
        hasCompanyId: false,
        companyIdRelation: false,
        companyIdLeadingKey: false,
      };
      models.push(current);
      continue;
    }
    if (/^\}/.test(line)) {
      current = null;
      continue;
    }
    if (!current) continue;
    if (COMPANY_ID_FIELD.test(line)) {
      current.hasCompanyId = true;
      if (COMPANY_ID_FIELD_KEY.test(line)) current.companyIdLeadingKey = true;
    }
    if (COMPANY_ID_RELATION.test(line)) current.companyIdRelation = true;
    if (COMPANY_ID_LEADING_BLOCK_KEY.test(line)) current.companyIdLeadingKey = true;
  }
  return models;
}

function tenantKeyGaps(model: PrismaModel) {
  const gaps: string[] = [];
  if (!model.companyIdRelation) gaps.push("no relation over companyId");
  if (!model.companyIdLeadingKey) gaps.push("no @@id, @@unique or @@index that starts with companyId");
  return gaps;
}

const models = collectModels();

describe("prisma tenant foreign key convention", () => {
  it("every model carries a companyId field or is an allowlisted global model", () => {
    const violations = models
      .filter((model) => !model.hasCompanyId && !TENANT_FK_ALLOWLIST.has(model.name))
      .map((model) => `prisma/schema.prisma:${model.line} model ${model.name} lacks companyId and is not allowlisted`);

    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("relates and indexes every companyId, or names the model as an exception", () => {
    const violations = models
      .filter((model) => model.hasCompanyId && !TENANT_KEY_EXCEPTIONS.has(model.name))
      .flatMap((model) =>
        tenantKeyGaps(model).map((gap) => `prisma/schema.prisma:${model.line} model ${model.name}: ${gap}`),
      );

    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("sees the expected schema surface", () => {
    expect(models.length).toBeGreaterThan(40);
    expect(models.some((model) => model.name === "Company")).toBe(true);
    expect(models.filter((model) => model.hasCompanyId).length).toBeGreaterThan(35);
    expect(models.filter((model) => model.companyIdRelation).length).toBeGreaterThan(35);
  });

  it("keeps the allowlist free of stale or tenant-scoped entries", () => {
    const byName = new Map(models.map((model) => [model.name, model]));
    const stale = [...TENANT_FK_ALLOWLIST].filter((entry) => {
      const model = byName.get(entry);
      return !model || model.hasCompanyId;
    });

    expect(stale, stale.join("\n")).toEqual([]);
  });

  it("keeps the tenant key exceptions free of models that relate and index their companyId", () => {
    const byName = new Map(models.map((model) => [model.name, model]));
    const stale = [...TENANT_KEY_EXCEPTIONS.keys()].filter((entry) => {
      const model = byName.get(entry);
      return !model || !model.hasCompanyId || tenantKeyGaps(model).length === 0;
    });

    expect(stale, stale.join("\n")).toEqual([]);
  });
});
