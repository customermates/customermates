import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { REPO_ROOT } from "./walk";

import { AUTHORABLE_AI_CLIENT_IDENTITIES } from "@/components/ai-connection/ai-client-identities";
import {
  DEMO_VISUAL_PEOPLE,
  DEMO_VISUAL_PROVIDER_PERSON_PAIRINGS,
} from "@/components/marketing/visuals/demo-visual-catalog";
import {
  APPROVED_NATIVE_VISUAL_ASSETS,
  VISUAL_AGENT_PROVIDER_FIXTURES,
  VISUAL_AUTOMATION_PROVIDER_FIXTURES,
  VISUAL_CONVERSATION_FIXTURES,
  VISUAL_PERSON_FIXTURES,
  VISUAL_PROVIDER_SET_FIXTURES,
  VISUAL_RECORD_FIXTURES,
  VISUAL_STATUS_FIXTURES,
  getNativeVisualFixtureCatalog,
  listVisualPeople,
  listVisualRecords,
} from "@/components/marketing/visuals/native-fixtures";
import {
  NativeAgentProviderIdentity,
  NativeAutomationProviderIdentity,
  NativeRecordIdentity,
} from "@/components/marketing/visuals/native-visual-primitives";
import { ASSET_LOCALES } from "@/i18n/locale-registry";
import { CONNECT_CHANNELS } from "@/ee/messaging/connect/connect-channels";
import { SYNTHETIC_COMPANY_MEMBER_DEFINITIONS } from "@/prisma/seeds/members";
import { solutionContent } from "@/prisma/seeds/solutions/define-solution";
import { SOLUTION_DEFINITIONS } from "@/prisma/seeds/solutions/definitions";

function localAsset(url: string) {
  return new URL(url).pathname;
}

const SEEDED_CONTACTS = Object.entries(SOLUTION_DEFINITIONS).flatMap(([solution, definition]) =>
  (solutionContent(definition, "en").records.contact ?? []).map((record) => ({
    asset: localAsset(record.avatar ?? ""),
    key: record.key,
    name: `${record.values.firstName} ${record.values.lastName}`,
    solution,
  })),
);

function sorted<T>(values: readonly T[]) {
  return [...values].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
}

function objectKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(objectKeys);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => [key, ...objectKeys(child)]);
}

describe("marketing visual fixture catalog", () => {
  it("offers only approved leaf AI identities and renders Cursor through the native logo primitive", () => {
    expect(Object.keys(AUTHORABLE_AI_CLIENT_IDENTITIES)).toEqual(["chatgpt", "claude", "cursor", "gemini", "grok"]);
    expect(VISUAL_AGENT_PROVIDER_FIXTURES).toBe(AUTHORABLE_AI_CLIENT_IDENTITIES);
    expect(AUTHORABLE_AI_CLIENT_IDENTITIES).not.toHaveProperty("openai");
    expect(AUTHORABLE_AI_CLIENT_IDENTITIES).not.toHaveProperty("codex");

    for (const [provider, fixture] of Object.entries(AUTHORABLE_AI_CLIENT_IDENTITIES)) {
      const markup = renderToStaticMarkup(
        createElement(NativeAgentProviderIdentity, {
          provider: provider as keyof typeof AUTHORABLE_AI_CLIENT_IDENTITIES,
        }),
      );
      expect(markup).toContain(`data-native-agent-provider="${provider}"`);
      expect(markup).toContain(fixture.name);
    }

    const cursor = renderToStaticMarkup(createElement(NativeAgentProviderIdentity, { provider: "cursor" }));
    expect(cursor).toContain('viewBox="0 0 466.73 532.09"');
  });

  it("keeps n8n as an approved automation identity rather than an AI-client substitute", () => {
    expect(VISUAL_AUTOMATION_PROVIDER_FIXTURES).toEqual({
      n8n: {
        asset: "/icons/integrations/n8n.svg",
        name: "n8n",
      },
    });

    const n8n = renderToStaticMarkup(
      createElement(NativeAutomationProviderIdentity, {
        descriptor: "Automations",
        provider: "n8n",
      }),
    );
    expect(n8n).toContain('data-native-automation-provider="n8n"');
    expect(n8n).toContain("Automations");
    expect(n8n).toContain("/icons/integrations/n8n.svg");
    expect(AUTHORABLE_AI_CLIENT_IDENTITIES).not.toHaveProperty("n8n");
  });

  it("projects all safe demo people without exposing private seed fields", () => {
    const contacts = Object.values(DEMO_VISUAL_PEOPLE).filter(({ roles }) =>
      (roles as readonly string[]).includes("contact"),
    );
    const members = Object.values(DEMO_VISUAL_PEOPLE).filter(({ roles }) =>
      (roles as readonly string[]).includes("member"),
    );
    const messagingParticipants = Object.values(DEMO_VISUAL_PEOPLE).filter(({ roles }) =>
      (roles as readonly string[]).includes("messaging-participant"),
    );
    const sourceContacts = SEEDED_CONTACTS.map(({ asset, name }) => ({ asset, name }));
    const sourceMembers = SYNTHETIC_COMPANY_MEMBER_DEFINITIONS.map(({ avatarPath, firstName, lastName }) => ({
      asset: localAsset(avatarPath),
      name: `${firstName} ${lastName}`,
    }));
    const photoPeople = new Set([...sourceContacts, ...sourceMembers].map(({ asset, name }) => `${asset}:${name}`));

    expect(contacts.length).toBeGreaterThan(0);
    expect(members).toHaveLength(sourceMembers.length);
    expect(Object.keys(DEMO_VISUAL_PEOPLE)).toHaveLength(contacts.length + members.length);
    const catalogContacts = contacts.map(({ asset, name }) => ({ asset, name }));
    for (const contact of catalogContacts) expect(sourceContacts, contact.name).toContainEqual(contact);
    expect(new Set(catalogContacts.map(({ asset }) => asset)).size).toBe(catalogContacts.length);
    expect(sorted(members.map(({ asset, name }) => ({ asset, name })))).toEqual(sorted(sourceMembers));
    expect(messagingParticipants.length).toBeGreaterThan(0);
    for (const { asset, name } of messagingParticipants) expect(photoPeople.has(`${asset}:${name}`), name).toBe(true);
    expect(VISUAL_PERSON_FIXTURES).toBe(DEMO_VISUAL_PEOPLE);

    const catalog = getNativeVisualFixtureCatalog();
    const forbiddenKeys = new Set(["email", "phone", "profileUrl", "occupation", "password", "messages", "company"]);
    expect(objectKeys(catalog).filter((key) => forbiddenKeys.has(key))).toEqual([]);
    expect(JSON.stringify(catalog)).not.toMatch(/https?:\/\/|@/u);

    const projectionSource = readFileSync(
      join(REPO_ROOT, "components/marketing/visuals/demo-visual-catalog.ts"),
      "utf8",
    );
    expect(projectionSource).not.toMatch(/^import\s/mu);
  });

  it("pairs every channel with approved messaging participants", () => {
    const participants = new Set(
      Object.entries(DEMO_VISUAL_PEOPLE)
        .filter(([, { roles }]) => (roles as readonly string[]).includes("messaging-participant"))
        .map(([id]) => id),
    );
    const projectedPairings = Object.entries(DEMO_VISUAL_PROVIDER_PERSON_PAIRINGS).flatMap(([provider, personIds]) =>
      personIds.map((person) => `${provider}:${person}`),
    );

    for (const pairing of projectedPairings) expect(participants.has(pairing.split(":")[1]), pairing).toBe(true);
    expect(listVisualPeople({ provider: "gmail" }).map(({ id }) => id)).toEqual([
      "clara-neumann",
      "diane-harlow",
      "james-finch",
      "nina-castillo",
    ]);
    expect(listVisualPeople({ provider: "gmail", role: "contact" }).map(({ id }) => id)).toEqual([
      "diane-harlow",
      "james-finch",
      "nina-castillo",
    ]);
    expect(listVisualPeople({ provider: "instagram" }).map(({ id }) => id)).toEqual(["megan-hughes"]);
    expect(listVisualPeople({ provider: "outlook" }).map(({ id }) => id)).toEqual(["chloe-bennett"]);
    expect(listVisualPeople({ provider: "telegram" }).map(({ id }) => id)).toEqual(["lucas-grant"]);
  });

  it("pairs every contact with a channel they have a seeded conversation on", () => {
    const accounts: Record<string, string> = { gmail: "google" };
    for (const [provider, personIds] of Object.entries(DEMO_VISUAL_PROVIDER_PERSON_PAIRINGS)) {
      for (const personId of personIds) {
        const person = DEMO_VISUAL_PEOPLE[personId];
        const contact = SEEDED_CONTACTS.find(({ asset }) => asset === person.asset);
        if (!contact) continue;
        const threads =
          solutionContent(SOLUTION_DEFINITIONS[contact.solution as keyof typeof SOLUTION_DEFINITIONS], "en").messaging
            ?.threads ?? [];
        const account = accounts[provider] ?? provider;
        expect(
          threads.some((thread) => thread.account === account && thread.with.includes(contact.key)),
          `${person.name} on ${provider}`,
        ).toBe(true);
      }
    }
  });

  it("keeps the unified-inbox provider set and highlighted conversation tied to product authorities", () => {
    const supportedProviders = new Set(
      Object.values(CONNECT_CHANNELS).flatMap(({ providers }) =>
        providers.map((provider) => (provider === "google" ? "gmail" : provider)),
      ),
    );

    expect(sorted(VISUAL_PROVIDER_SET_FIXTURES["unified-inbox"].providers)).toEqual(sorted([...supportedProviders]));
    expect(VISUAL_CONVERSATION_FIXTURES["gmail-rollout-next-steps"]).toMatchObject({
      person: "nina-castillo",
      provider: "gmail",
      state: "open",
      subject: "Next steps for the rollout",
    });
    expect(VISUAL_CONVERSATION_FIXTURES["gmail-rollout-next-steps"].localizedSubject).toEqual({
      de: "Nächste Schritte für den Rollout",
      en: "Next steps for the rollout",
      es: "Próximos pasos del despliegue",
      nl: "Volgende stappen voor de uitrol",
      pl: "Kolejne kroki wdrożenia",
      pt: "Próximos passos da implantação",
    });
  });

  it("projects ten deals with a Status and consistent value facts", () => {
    const records = Object.values(VISUAL_RECORD_FIXTURES);

    expect(records).toHaveLength(10);
    for (const record of records) {
      const status = VISUAL_STATUS_FIXTURES[record.status];
      expect(record).toMatchObject({
        assignee: "max-bergmann",
        currency: "EUR",
        kind: "deal",
      });
      expect(record.status).toMatch(/^deal-(open|won|lost|abandoned)$/u);
      expect(record.weightedValue).toBeCloseTo((record.totalValue * status.weight) / 100, 2);
    }

    expect(Object.values(VISUAL_STATUS_FIXTURES).map(({ label, weight }) => [label, weight])).toEqual([
      ["Open", 30],
      ["Won", 100],
      ["Lost", 0],
      ["Abandoned", 0],
    ]);
    expect(listVisualRecords({ status: "deal-won" })).toHaveLength(4);
    expect(listVisualRecords({ assignee: "sofia-rossi" })).toEqual([]);

    const focal = VISUAL_RECORD_FIXTURES["deal-sonnenhof-fire-safety"];
    expect(focal.totalQuantity).toBeGreaterThan(0);
    expect(focal).not.toHaveProperty("organization");
  });

  it("names every demo deal in each asset locale, keeping the seeded English name", () => {
    for (const [id, record] of Object.entries(VISUAL_RECORD_FIXTURES)) {
      expect(Object.keys(record.localizedName).sort(), id).toEqual([...ASSET_LOCALES].sort());
      expect(record.localizedName.en, id).toBe(record.name);
      expect(record.localizedName.de, id).not.toBe(record.name);
    }

    const german = renderToStaticMarkup(
      createElement(NativeRecordIdentity, { locale: "de", record: "deal-sonnenhof-fire-safety" }),
    );
    expect(german).toContain("Sonnenhof Fire and Safety - Jahresinspektion");
    expect(german).toContain("Offen");
    expect(german).not.toContain("Sonnenhof Fire and Safety - annual inspections");
  });

  it("keeps the authoring catalog deterministic, local, complete and executable", () => {
    const first = `${JSON.stringify(getNativeVisualFixtureCatalog(), null, 2)}\n`;
    const second = `${JSON.stringify(getNativeVisualFixtureCatalog(), null, 2)}\n`;
    const scriptPath = join(REPO_ROOT, "scripts/list-marketing-visual-fixtures.ts");
    const output = execFileSync(process.execPath, ["--import", "tsx", scriptPath], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    const packageJson = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };

    expect(first).toBe(second);
    expect(output).toBe(first);
    expect(packageJson.scripts["marketing:visual-catalog"]).toBe("tsx scripts/list-marketing-visual-fixtures.ts");
    expect(readFileSync(scriptPath, "utf8")).not.toMatch(/fetch\s*\(|writeFile|openai|anthropic|replicate/u);
    for (const asset of APPROVED_NATIVE_VISUAL_ASSETS) {
      expect(existsSync(join(REPO_ROOT, "public", asset))).toBe(true);
    }
  });
});
