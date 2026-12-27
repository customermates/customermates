import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { AppLocale } from "@/i18n/locale-registry";
import { APP_LOCALES } from "@/i18n/locale-registry";
import { REPO_ROOT } from "@/tests/conventions/walk";

const WORDS: Record<AppLocale, { connection: RegExp; onlyIf: RegExp; version: RegExp }> = {
  de: { connection: /Verbindung/, onlyIf: /\. Wenn /, version: /Version/ },
  en: { connection: /connection/, onlyIf: /\. If /, version: /version/ },
  es: { connection: /conexión/, onlyIf: /\. Si /, version: /versión/ },
  fr: { connection: /connexion/, onlyIf: /: si /, version: /version/ },
  it: { connection: /connessione/, onlyIf: /\. Se /, version: /versione/ },
  nl: { connection: /verbinding/, onlyIf: /\. Had je /, version: /versie/ },
  pl: { connection: /połączenie/i, onlyIf: /\. Jeśli /, version: /wersja/ },
  pt: { connection: /conexão/, onlyIf: /\. Se /, version: /versão/ },
};

function errorCard(locale: AppLocale): Record<string, string> {
  const catalog = JSON.parse(readFileSync(join(REPO_ROOT, "i18n", "locales", `${locale}.json`), "utf8")) as {
    ErrorCard: Record<string, string>;
  };
  return catalog.ErrorCard;
}

describe("error page copy", () => {
  it.each(APP_LOCALES)("says plainly what happened in %s", (locale) => {
    const { subtitle, title } = errorCard(locale);

    expect(`${title} ${subtitle}`).not.toMatch(/[!¡]/);
    expect(subtitle).toMatch(/\.$/);
  });

  it.each(APP_LOCALES)("names both reasons for a file that did not load in %s", (locale) => {
    const { newVersion } = errorCard(locale);

    expect(newVersion).toMatch(WORDS[locale].connection);
    expect(newVersion).toMatch(WORDS[locale].version);
  });

  it.each(APP_LOCALES)("asks about a change only if there was one after a broken connection in %s", (locale) => {
    expect(errorCard(locale).transportInterrupted).toMatch(WORDS[locale].onlyIf);
  });
});
