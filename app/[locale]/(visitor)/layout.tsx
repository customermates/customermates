import "@/styles/application.css";

import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";

import { VisitorShell } from "./visitor-shell";

import { VisitorStoreProvider } from "@/app/stores/visitor-store.provider";
import { env } from "@/env";
import { DEFAULT_LOCALE, isRoutingLocale } from "@/i18n/locale-registry";
import { VISITOR_PAGE_MESSAGES, pickMessages } from "@/i18n/message-scopes";
import { TIME_ZONE } from "@/i18n/time-zone";

export const dynamic = "force-dynamic";

type Props = {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
};

export default async function VisitorLayout({ children, params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={pickMessages(await getMessages(), VISITOR_PAGE_MESSAGES)}
      timeZone={TIME_ZONE}
    >
      <VisitorStoreProvider appMode={env.APP_MODE} locale={isRoutingLocale(locale) ? locale : DEFAULT_LOCALE}>
        <VisitorShell>{children}</VisitorShell>
      </VisitorStoreProvider>
    </NextIntlClientProvider>
  );
}
