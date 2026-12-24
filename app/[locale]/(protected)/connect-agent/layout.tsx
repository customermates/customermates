import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";

import { CONNECT_AGENT_PAGE_MESSAGES, pickMessages } from "@/i18n/message-scopes";
import { TIME_ZONE } from "@/i18n/time-zone";

type Props = {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
};

export default async function ConnectAgentLayout({ children, params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={pickMessages(await getMessages(), CONNECT_AGENT_PAGE_MESSAGES)}
      timeZone={TIME_ZONE}
    >
      {children}
    </NextIntlClientProvider>
  );
}
