import type { AbstractIntlMessages } from "next-intl";
import type { AppLocale } from "./locale-registry";

import { errorReportingEnabled } from "@/core/errors/reporting-provider";

import { messagesForErrorReporting } from "./error-reporting-messages";

export async function loadMessages(locale: AppLocale): Promise<AbstractIntlMessages> {
  const messages = (await import(`./locales/${locale}.json`)).default;
  return messagesForErrorReporting(messages, errorReportingEnabled());
}
