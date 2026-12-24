import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { REPO_ROOT, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";
import { unreviewedExceptionAdditions } from "./exception-membership";

import { APP_LOCALES, CONTENT_LOCALES } from "@/i18n/locale-registry";

type Allowlist = Readonly<Record<string, string>>;
type Messages = Readonly<Record<string, string>>;

function flattenMessages(value: unknown, prefix = ""): [string, string][] {
  if (typeof value === "string") return [[prefix, value]];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => flattenMessages(child, prefix ? `${prefix}.${key}` : key));
}

function messagesOf(locale: string): Messages {
  const path = join(REPO_ROOT, "i18n", "locales", `${locale}.json`);
  return Object.fromEntries(flattenMessages(JSON.parse(readFileSync(path, "utf8")) as unknown));
}

const EN = messagesOf("en");
const DE = messagesOf("de");
const TRANSLATIONS = APP_LOCALES.filter((locale) => locale !== "en").map(messagesOf);
const NON_GERMAN_TRANSLATIONS = APP_LOCALES.filter((locale) => locale !== "en" && locale !== "de").map(messagesOf);

function distinguishedInEveryLocale(a: string, b: string, translations: readonly Messages[]) {
  return (
    translations.length > 0 &&
    translations.every(
      (messages) => messages[a] !== undefined && messages[b] !== undefined && messages[a] !== messages[b],
    )
  );
}

function enforce(violations: string[], exemptions: Allowlist = {}) {
  expect(violations.filter((violation) => !(violation in exemptions))).toEqual([]);
  expect(Object.keys(exemptions).filter((entry) => !violations.includes(entry))).toEqual([]);
}

const SHARED_ACTION_KEYS = [
  "Common.actions.add",
  "Common.actions.back",
  "Common.actions.cancel",
  "Common.actions.clear",
  "Common.actions.close",
  "Common.actions.delete",
  "Common.actions.discard",
  "Common.actions.loadMore",
  "Common.actions.refresh",
  "Common.actions.remove",
  "Common.actions.reset",
  "Common.actions.save",
];

function sharedActionWordViolations(messages: Messages, translations: readonly Messages[] = []) {
  return Object.entries(messages)
    .filter(
      ([key, value]) =>
        !SHARED_ACTION_KEYS.includes(key) &&
        SHARED_ACTION_KEYS.some(
          (shared) => messages[shared] === value && !distinguishedInEveryLocale(key, shared, translations),
        ),
    )
    .map(([key]) => key)
    .sort();
}

const SHARED_ACTION_WORD_EXEMPTIONS: Allowlist = {
  "AgentChat.approval.rejectAction":
    "Mate rejecting a proposed action is its own decision, not the shared footer Cancel; single consumer, so no new Common key",
};

describe("rules 30 and 58: shared action words come from one key", () => {
  it("labels the shared action words only through their Common.actions key", () => {
    enforce(sharedActionWordViolations(EN, TRANSLATIONS), SHARED_ACTION_WORD_EXEMPTIONS);
  });

  it("recognizes a duplicated action word", () => {
    expect(
      sharedActionWordViolations({
        "Common.actions.delete": "Delete",
        "Role.delete": "Delete",
      }),
    ).toEqual(["Role.delete"]);
  });

  it("treats a repeated English word as another concept only when every translation tells them apart", () => {
    const english = { "Common.actions.add": "Add", "Operators.add": "Add", "Toolbar.add": "Add" };
    const translations = [
      { "Common.actions.add": "Hinzufügen", "Operators.add": "Addieren", "Toolbar.add": "Hinzufügen" },
      { "Common.actions.add": "Añadir", "Operators.add": "Sumar", "Toolbar.add": "Agregar" },
    ];
    expect(sharedActionWordViolations(english, translations)).toEqual(["Toolbar.add"]);
  });
});

const SHORT_LABEL_WORDS = 3;

function divergentGermanLabels(english: Messages, german: Messages, otherTranslations: readonly Messages[] = []) {
  const keysByLabel = new Map<string, string[]>();
  for (const [key, value] of Object.entries(english)) {
    if (value.split(" ").length > SHORT_LABEL_WORDS) continue;
    keysByLabel.set(value, [...(keysByLabel.get(value) ?? []), key]);
  }
  return [...keysByLabel.entries()]
    .filter(([, keys]) =>
      keys.some((a) =>
        keys.some((b) => german[a] !== german[b] && !distinguishedInEveryLocale(a, b, otherTranslations)),
      ),
    )
    .map(([label]) => label)
    .sort();
}

const GERMAN_TERM_EXEMPTIONS: Allowlist = {
  Cancelled: "an aborted Mate action, a cancelled meeting and a terminated subscription",
  Contact: "the Contact list and the Contacted stage of a contact",
  Layout: "the table layout and an email signature template",
  Number: "the Number field type and the single-number widget display",
};

describe("one German term per concept (owner 2026-10-08)", () => {
  it("translates each short English label with one German label", () => {
    enforce(divergentGermanLabels(EN, DE, NON_GERMAN_TRANSLATIONS), GERMAN_TERM_EXEMPTIONS);
  });

  it("recognizes a concept translated two ways", () => {
    expect(
      divergentGermanLabels({ a: "Owner", b: "Owner", c: "Save" }, { a: "Inhaber", b: "Besitzer", c: "Speichern" }),
    ).toEqual(["Owner"]);
  });

  it("accepts a German split only when every other translation draws the same distinction", () => {
    const english = { a: "Open", b: "Open", c: "Owner", d: "Owner" };
    const german = { a: "Öffnen", b: "Offen", c: "Inhaber", d: "Besitzer" };
    const others = [
      { a: "Abrir", b: "Abierto", c: "Propietario", d: "Propietario" },
      { a: "Ouvrir", b: "Ouvert", c: "Propriétaire", d: "Détenteur" },
    ];
    expect(divergentGermanLabels(english, german, others)).toEqual(["Owner"]);
  });
});

const RETIRED_TERMS: Readonly<Record<string, RegExp>> = {
  "my-profile": /\bMy Profile\b|\bMein Profil\b/i,
  "my-company": /\bMy Company\b|\bMein Unternehmen\b/i,
  "company-settings": /\bcompany settings\b|\bUnternehmenseinstellungen\b/i,
  "save-changes": /\bSave changes\b|Änderungen speichern/i,
  "activity-connection": /\bactivity connections?\b|\bAktivitätsverbindung\w*/i,
  "archive-configuration":
    /\barchiv(?:e|es|ing) (?:a |the |this )?(?:list|field|relationship)s?\b|\barchived (?:fields|relationships)\b|\b(?:Liste|Feld|Beziehung)\w* archiv\w*/i,
  "connections-page":
    /\bChannels & calendars\b|\bAPI keys & connectors\b|\bKanäle & Kalender\b|\bAPI-Schlüssel & Konnektoren\b/i,
  admin:
    /\bworkspace administrators?\b|\bWorkspace-Administrat\w*|\bAdministratorin\w*|\bUnternehmensadmins?\b|\bPerson(?:en)? mit Admin-Rechten\b/i,
  approve: /genehmig/i,
  conversation:
    /\bKonversation|\b(?:Private|Shared|Resync|Select a) thread\b|\bthread settings\b|\bShared? to CRM\b|\bim CRM (?:ge)?teil/i,
  "ai-credits": /\b(?:Assistant|Mate)[ -]credits?\b|\b(?:KI|Assistenten)-Guthaben\b/i,
};

type TextUnit = { file: string; text: string };

function wordingCorpus(): TextUnit[] {
  const messages = CONTENT_LOCALES.map((locale) => ({
    file: `i18n/locales/${locale}.json`,
    text: Object.values(messagesOf(locale)).join("\n"),
  }));
  const docs = walkFiles(join(REPO_ROOT, "content", "docs"), (path) => path.endsWith(".mdx")).map((path) => ({
    file: relative(REPO_ROOT, path),
    text: readFileSync(path, "utf8"),
  }));
  return [...messages, ...docs];
}

function retiredTermViolations(units: TextUnit[]) {
  return units
    .flatMap(({ file, text }) =>
      Object.entries(RETIRED_TERMS)
        .filter(([, pattern]) => pattern.test(text))
        .map(([term]) => `${file}#${term}`),
    )
    .sort();
}

describe("rules 30, 33, 43, 50 and 51: retired UI names leave messages and docs", () => {
  it("names no retired UI place or action in the messages or the product docs", () => {
    enforce(retiredTermViolations(wordingCorpus()));
  });

  it("recognizes each retired term in English and German", () => {
    const units = [
      { file: "a", text: "Open My Profile and archive the field." },
      {
        file: "b",
        text: "Öffne Mein Unternehmen und klicke auf Änderungen speichern.",
      },
      { file: "c", text: "Connect it under Channels & calendars." },
      { file: "d", text: "Verbinde es unter API-Schlüssel & Konnektoren." },
      { file: "e", text: "Ask a workspace administrator." },
      { file: "f", text: "Eine Person mit Admin-Rechten muss die Anfrage genehmigen." },
      { file: "g", text: "Open Thread settings and choose Shared to CRM." },
      { file: "h", text: "Diese Konversation ist privat." },
      { file: "i", text: "Your Assistant credits ran out." },
      { file: "j", text: "Mate verbraucht dein KI-Guthaben." },
    ];
    expect(retiredTermViolations(units)).toEqual([
      "a#archive-configuration",
      "a#my-profile",
      "b#my-company",
      "b#save-changes",
      "c#connections-page",
      "d#connections-page",
      "e#admin",
      "f#admin",
      "f#approve",
      "g#conversation",
      "h#conversation",
      "i#ai-credits",
      "j#ai-credits",
    ]);
  });
});

describe("exception membership against the review base", () => {
  it(
    "adds no exception members beyond the review base and the reviewed additions",
    () => {
      expect(unreviewedExceptionAdditions("ui-wording.test.ts")).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
