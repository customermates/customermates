import "@/styles/application.css";

import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";

import { EntryShell } from "./entry-shell";

import { EntryStoreProvider } from "@/app/stores/entry-store.provider";
import { env } from "@/env";
import { DEFAULT_LOCALE, isRoutingLocale } from "@/i18n/locale-registry";
import { ENTRY_PAGE_MESSAGES, pickMessages } from "@/i18n/message-scopes";
import { TIME_ZONE } from "@/i18n/time-zone";

type Props = {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
};

export default async function EntryLayout({ children, params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={pickMessages(await getMessages(), ENTRY_PAGE_MESSAGES)}
      timeZone={TIME_ZONE}
    >
      <EntryStoreProvider appMode={env.APP_MODE} locale={isRoutingLocale(locale) ? locale : DEFAULT_LOCALE}>
        <EntryShell appMode={env.APP_MODE}>{children}</EntryShell>
      </EntryStoreProvider>
    </NextIntlClientProvider>
  );
}
