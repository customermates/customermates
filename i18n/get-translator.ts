import { createTranslator } from "next-intl";

import type { AppLocale } from "./locale-registry";

import { loadMessages } from "./messages";

export type Translator = ((key: string, values?: Record<string, string | number | Date>) => string) & {
  raw: (key: string) => unknown;
};

export async function getTranslator(locale: AppLocale, namespace?: string): Promise<Translator> {
  const messages = await loadMessages(locale);
  return createTranslator({ locale, messages, namespace }) as unknown as Translator;
}
