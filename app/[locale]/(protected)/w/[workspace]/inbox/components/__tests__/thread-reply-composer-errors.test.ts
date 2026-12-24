import type { RootStore } from "@/core/stores/root.store";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { MessagingProvider } from "@/generated/prisma";

const harness = vi.hoisted(() => ({ rootStore: {} as Record<string, unknown> }));

vi.mock("../../actions", () => ({}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/inbox" }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/components/editor/email-markdown-editor", () => ({
  EmailMarkdownEditor: ({ ariaDescribedBy, invalid }: { ariaDescribedBy?: string; invalid?: boolean }) =>
    createElement("div", { "aria-describedby": ariaDescribedBy, "aria-invalid": invalid, "data-part": "text" }),
}));

import { ThreadComposeStore } from "../thread-compose.store";
import { ThreadReplyComposer } from "../thread-reply-composer";

const THREAD_ID = "00000000-0000-4000-8000-000000000001";
const RECIPIENT = "recipient@example.com";

function shownWithErrors(provider: MessagingProvider, wrong: Record<string, string>) {
  const threadComposeStore = new ThreadComposeStore(harness.rootStore as unknown as RootStore);
  harness.rootStore.threadComposeStore = threadComposeStore;
  threadComposeStore.initialize({ provider, threadId: THREAD_ID, defaultRecipients: [RECIPIENT] });
  threadComposeStore.onChange("body", "A long text");
  threadComposeStore.setError(
    z.treeifyError(
      new z.ZodError(
        Object.entries(wrong).map(([field, message]) => ({ code: "custom", path: [field], message, input: undefined })),
      ),
    ),
  );
  return renderToStaticMarkup(createElement(ThreadReplyComposer, { provider, threadId: THREAD_ID }));
}

beforeEach(() => {
  harness.rootStore = {
    userStore: { can: () => true, user: { id: "user", companyId: "company" } },
    connectedAccountsStore: { items: [] },
    localeStore: { getTranslation: (key: string) => key },
    messagingThreadDetailStore: {},
  };
});

describe("a message that cannot be sent", () => {
  it("says below subject, recipients and text of an email what is wrong", () => {
    const html = shownWithErrors(MessagingProvider.google, {
      subject: "Subject too long.",
      recipients: "One address is wrong.",
      body: "Text too long.",
    });

    expect(html).toMatch(/px-3[^"]*"><p[^>]*id="subject-error" role="alert">Subject too long\./u);
    expect(html).toMatch(/id="recipients-error" role="alert">One address is wrong\./u);
    expect(html).toMatch(/px-3[^"]*"><p[^>]*id="body-error" role="alert">Text too long\./u);
    expect(html).toMatch(/aria-describedby="body-error" aria-invalid="true" data-part="text"/u);
  });

  it("says below the text of a chat message what is wrong", () => {
    const html = shownWithErrors(MessagingProvider.linkedin, { body: "Text too long." });

    expect(html).toMatch(/px-3[^"]*"><p[^>]*id="inbox-reply-input-error" role="alert">Text too long\./u);
  });
});
