import { latin, mono } from "./fonts";
import { Providers } from "./providers";

import { env } from "@/env";
import { sessionHintDocumentScript } from "@/features/auth/session-hint";
import { PUBLIC_PAGE_MESSAGES, pickMessages } from "@/i18n/message-scopes";

type Props = {
  children: React.ReactNode;
  displayLanguage: string;
  messages: Record<string, unknown>;
};

export function RootDocument({ children, displayLanguage, messages }: Props) {
  return (
    <html
      suppressHydrationWarning
      className={`${latin.variable} ${mono.variable} ${latin.className}`}
      data-app-mode={env.APP_MODE}
      data-scroll-behavior="smooth"
      lang={displayLanguage}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: sessionHintDocumentScript }} />
      </head>

      <body className="h-svh flex flex-col font-sans antialiased print:block print:h-auto">
        <Providers displayLanguage={displayLanguage} messages={pickMessages(messages, PUBLIC_PAGE_MESSAGES)}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
