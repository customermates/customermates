import type { ReactNode } from "react";

import { AppLink } from "@/components/shared/app-link";

export const LEGAL_DOCUMENT_LINKS = {
  dataPrivacyLink: (chunks: ReactNode) => (
    <AppLink inheritSize appearance="inline" href="/privacy" target="_blank">
      {chunks}
    </AppLink>
  ),
  dpaLink: (chunks: ReactNode) => (
    <AppLink inheritSize appearance="inline" href="/dpa" target="_blank">
      {chunks}
    </AppLink>
  ),
  termsOfServiceLink: (chunks: ReactNode) => (
    <AppLink inheritSize appearance="inline" href="/terms" target="_blank">
      {chunks}
    </AppLink>
  ),
};
