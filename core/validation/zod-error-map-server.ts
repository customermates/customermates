import type { $ZodIssue, ParseContext } from "zod/v4/core";
import type * as ZodLocaleModule from "zod/v4/locales/en.js";

import { getTranslations } from "next-intl/server";

import { issueText } from "./issue-text";
import { createErrorHandler } from "./validation.utils";

import { getTranslator } from "@/i18n/get-translator";
import { appLocaleOrDefault, validationTagFor, type AppLocale } from "@/i18n/locale-registry";
import { getRequestAppLocale } from "@/i18n/request-app-locale";

type MessageReader = {
  (key: string, values?: Record<string, number>): string;
  raw: (key: string) => unknown;
};

const localeLoaders = new Map<string, () => Promise<typeof ZodLocaleModule>>([
  ["en", () => import("zod/v4/locales/en.js")],
  ["de", () => import("zod/v4/locales/de.js")],
  ["fr", () => import("zod/v4/locales/fr.js")],
  ["it", () => import("zod/v4/locales/it.js")],
  ["es", () => import("zod/v4/locales/es.js")],
  ["pt", () => import("zod/v4/locales/pt.js")],
  ["pl", () => import("zod/v4/locales/pl.js")],
  ["nl", () => import("zod/v4/locales/nl.js")],
]);

async function localization(): Promise<{ appLocale: AppLocale; messages: MessageReader }> {
  try {
    return { appLocale: await getRequestAppLocale(), messages: await getTranslations() };
  } catch {
    const appLocale = appLocaleOrDefault(undefined);
    return { appLocale, messages: await getTranslator(appLocale) };
  }
}

function lazyErrorMessages(t: MessageReader): Record<string, string> {
  const resolved = new Map<string, string>();

  return new Proxy<Record<string, string>>(
    {},
    {
      get: (_, code) => {
        if (typeof code !== "string") return undefined;
        if (!resolved.has(code)) resolved.set(code, t.raw(`Common.errors.${code}`) as string);
        return resolved.get(code);
      },
    },
  );
}

export async function getZodParseContext(): Promise<ParseContext<$ZodIssue>> {
  const { appLocale, messages: t } = await localization();

  const customErrorTranslations = lazyErrorMessages(t);

  const loadLocale = localeLoaders.get(validationTagFor(appLocale));
  if (!loadLocale) throw new Error("Unsupported Zod validation locale");
  const localeModule = await loadLocale();
  const localeConfig = localeModule.default();

  const customError = createErrorHandler(customErrorTranslations);

  return {
    error: (issue) => customError(issue) ?? issueText(issue, t) ?? localeConfig.localeError(issue),
  };
}
