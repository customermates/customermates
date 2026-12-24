"use client";

import "@/styles/site";
import { latin } from "./fonts";

import { useEffect, useState } from "react";

import { ErrorPageView } from "@/components/shared/error-page-view";
import { useNextPage } from "@/core/browser/leaving-page";
import { captureError } from "@/core/errors/client-reporter";
import { errorReportingEnabled } from "@/core/errors/reporting-provider";
import { defaultGlobalErrorFallback, globalErrorFallback } from "@/i18n/global-error-copy";

type Props = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function GlobalError({ error, reset }: Props) {
  useNextPage();
  const [fallback, setFallback] = useState(defaultGlobalErrorFallback);

  useEffect(() => setFallback(globalErrorFallback()), []);

  useEffect(() => {
    captureError(error);
  }, [error]);

  const { copy, locale } = fallback;

  return (
    <html className={`${latin.variable} ${latin.className} dark`} lang={locale}>
      <body className="h-svh flex flex-col font-sans antialiased">
        <ErrorPageView
          backHref="/"
          backLabel={copy.backLabel}
          body={errorReportingEnabled() ? copy.body : copy.unreportedBody}
          retryLabel={copy.retryLabel}
          subtitle={copy.subtitle}
          title={copy.title}
          onRetry={() => reset()}
        />
      </body>
    </html>
  );
}
