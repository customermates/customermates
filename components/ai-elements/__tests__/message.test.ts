import type { ReactNode } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/core/utils/clipboard", () => ({ copyToClipboard: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => true }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ agentChatStore: { enabled: true, isOpen: true }, agentUiControlStore: { active: null } }),
}));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, href, ...props }: { children: ReactNode; href: string }) =>
    createElement("a", { ...props, "data-intl-link": "true", href: `/en${href}` }, children),
  usePathname: () => "/dashboard",
}));
vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => children,
  Tooltip: ({ children }: { children: ReactNode }) => createElement("div", { "data-slot": "tooltip" }, children),
  TooltipContent: ({ children }: { children: ReactNode }) =>
    createElement("span", { "data-slot": "tooltip-content" }, children),
  TooltipTrigger: ({ children }: { children: ReactNode }) =>
    createElement("span", { "data-slot": "tooltip-trigger" }, children),
}));

import { MessageResponse, messageLinkTarget } from "../message";

const markdownTable = `| Opportunity | Account | Value |
| --- | --- | ---: |
| Migration | Continental | €340,000 |`;

describe("MessageResponse tables", () => {
  it("uses one platform table surface with actions below it", () => {
    const markup = renderToStaticMarkup(createElement(MessageResponse, null, markdownTable));
    const frameIndex = markup.indexOf('data-slot="message-table-frame"');
    const actionsIndex = markup.indexOf('data-slot="message-table-actions"');

    expect(frameIndex).toBeGreaterThan(-1);
    expect(actionsIndex).toBeGreaterThan(frameIndex);
    expect(markup).toContain('aria-label="AgentChat.ui.copyTable"');
    expect(markup).toContain('aria-label="AgentChat.ui.downloadTable"');
    expect(markup).toContain("justify-start");
    expect(markup).not.toContain("justify-end");
    expect(markup).toContain("text-[11px] font-medium uppercase tracking-wide");
    expect(markup).not.toContain('data-streamdown="table-wrapper"');
    expect(markup).not.toContain("View fullscreen");
  });

  it("hides table actions while a response is streaming", () => {
    const markup = renderToStaticMarkup(
      createElement(MessageResponse, { mode: "streaming", showTableActions: false }, markdownTable),
    );

    expect(markup).toContain('data-slot="message-table-frame"');
    expect(markup).not.toContain('data-slot="message-table-actions"');
  });
});

describe("MessageResponse links", () => {
  it("opens an in-app route in the same tab through the locale-aware app link", () => {
    const markup = renderToStaticMarkup(
      createElement(MessageResponse, null, "Change it in [Company settings](/company/settings)."),
    );

    expect(markup).toContain('data-intl-link="true"');
    expect(markup).toContain('href="/en/company/settings"');
    expect(markup).not.toContain("target=");
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain("AgentChat.ui.externalLinkTitle");
  });

  it("links a record page by its relative route", () => {
    const markup = renderToStaticMarkup(
      createElement(MessageResponse, null, "Record: [CRM Rollout](/deals/80000000-0000-4000-8000-000000000003)"),
    );

    expect(markup).toContain('href="/en/deals/80000000-0000-4000-8000-000000000003"');
    expect(markup).toContain(">CRM Rollout</a>");
    expect(markup).not.toContain("](");
  });

  it("renders an external link as a real anchor whose confirmation starts closed", () => {
    const markup = renderToStaticMarkup(
      createElement(MessageResponse, null, "Read [the guide](https://example.com/guide)."),
    );

    expect(markup).toContain('href="https://example.com/guide"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).not.toContain("data-intl-link");
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain("AgentChat.ui.externalLinkTitle");
  });

  it("treats relative and same-origin links as app routes and resolves the rest to absolute URLs", () => {
    const page = "http://localhost:4012/de/dashboard?tab=1";

    expect(messageLinkTarget("/company/settings", page)).toEqual({ kind: "app", href: "/company/settings" });
    expect(messageLinkTarget("http://localhost:4012/en/company/settings?x=1#roles", page)).toEqual({
      kind: "app",
      href: "/company/settings?x=1#roles",
    });
    expect(messageLinkTarget("#roles", page)).toEqual({ kind: "app", href: "/dashboard?tab=1#roles" });
    expect(messageLinkTarget("/inbox?threadId=abc")).toEqual({ kind: "app", href: "/inbox?threadId=abc" });
    expect(messageLinkTarget("//evil.example/company/settings", page)).toEqual({
      kind: "external",
      url: "http://evil.example/company/settings",
    });
    expect(messageLinkTarget("https://customermates.com/company/settings", page)).toEqual({
      kind: "external",
      url: "https://customermates.com/company/settings",
    });
    expect(messageLinkTarget("mailto:team@example.com", page)).toEqual({
      kind: "handoff",
      url: "mailto:team@example.com",
    });
    expect(messageLinkTarget("tel:+491234", page)).toEqual({ kind: "handoff", url: "tel:+491234" });
    expect(messageLinkTarget("http://[broken", page)).toBeNull();
  });

  it("keeps the host of a protocol-relative link and treats it as external", () => {
    const markup = renderToStaticMarkup(
      createElement(
        MessageResponse,
        null,
        [
          "[Proto link](//example.net/path)",
          "[Settings](//evil.example/company/settings)",
          '<a href="/\\example.net/other">Backslash</a>',
          '<a href="//example.net/raw">Raw</a>',
          "![Chart](//example.net/chart.png)",
        ].join(" "),
      ),
    );

    expect(markup).toContain('href="https://example.net/path"');
    expect(markup).toContain('href="https://evil.example/company/settings"');
    expect(markup).toContain('href="https://example.net/other"');
    expect(markup).toContain('href="https://example.net/raw"');
    expect(markup).not.toContain('href="/en/');
    expect(markup).not.toContain("data-intl-link");
  });

  it("never loads an image a reply names, on another host or on this one, and shows its text instead", () => {
    const markup = renderToStaticMarkup(
      createElement(
        MessageResponse,
        null,
        [
          "![Chart](https://example.net/chart.png?d=deal-names)",
          "![Proto](//example.net/chart.png)",
          "![Own](/api/v1/files/1/content)",
          '<img src="https://example.net/raw.png" alt="Raw">',
          "![Inline](data:image/png;base64,AAAA)",
        ].join("\n\n"),
      ),
    );

    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("example.net");
    expect(markup).not.toContain("/api/v1/files");
    for (const text of ["Chart", "Proto", "Own"]) expect(markup).toContain(text);
  });

  it("shows a blocked link or image as its text, with no untranslated marker", () => {
    const markup = renderToStaticMarkup(
      createElement(
        MessageResponse,
        null,
        [
          "[Bad link](javascript:alert(1))",
          "[Upper](HTTP://LOCALHOST:4012/settings/roles)",
          "[No slash](company/subscription)",
          "![Bad image](javascript:alert(1))",
        ].join(" "),
      ),
    );

    for (const text of ["Bad link", "Upper", "No slash", "Bad image"]) expect(markup).toContain(text);
    expect(markup).not.toContain("[blocked]");
    expect(markup).not.toContain("Blocked URL");
    expect(markup).not.toContain("Image blocked");
    expect(markup).not.toContain('href="javascript');
  });

  it("shows a link that is still streaming as its text, with no untranslated marker", () => {
    const markup = renderToStaticMarkup(
      createElement(MessageResponse, { mode: "streaming" }, "Read [the guide](https://example.com/gui"),
    );

    expect(markup).toContain("the guide");
    expect(markup).not.toContain("[blocked]");
    expect(markup).not.toContain("Blocked URL");
    expect(markup).not.toContain("streamdown:");
  });

  it("hands email and phone links to their app in place, without the website prompt", () => {
    const markup = renderToStaticMarkup(
      createElement(MessageResponse, null, "[Mail us](mailto:support@example.com) or [Call](tel:+491234)."),
    );

    expect(markup).toContain('href="mailto:support@example.com"');
    expect(markup).toContain('href="tel:+491234"');
    expect(markup).not.toContain("target=");
    expect(markup).not.toContain("data-intl-link");
  });

  it("keeps same-origin paths that are not localized pages unprefixed", () => {
    const page = "http://localhost:4012/de/dashboard";

    expect(messageLinkTarget("http://localhost:4012/api/v1/mcp", page)).toEqual({
      kind: "resource",
      href: "/api/v1/mcp",
    });
    expect(messageLinkTarget("/api/v1/openapi?format=json", page)).toEqual({
      kind: "resource",
      href: "/api/v1/openapi?format=json",
    });
    expect(messageLinkTarget("/llms.txt", page)).toEqual({ kind: "resource", href: "/llms.txt" });
    expect(messageLinkTarget("/v1/openapi.json", page)).toEqual({ kind: "resource", href: "/v1/openapi.json" });
    expect(messageLinkTarget("/.well-known/oauth-authorization-server", page)).toEqual({
      kind: "resource",
      href: "/.well-known/oauth-authorization-server",
    });
    expect(messageLinkTarget("/en/raw/docs/connect-cli.md", page)).toEqual({
      kind: "resource",
      href: "/en/raw/docs/connect-cli.md",
    });
    expect(messageLinkTarget("/settings/api-keys", page)).toEqual({ kind: "app", href: "/settings/api-keys" });
  });

  it("links the MCP address without a locale prefix", () => {
    vi.stubGlobal("window", { location: { href: "http://localhost:4012/en/dashboard" } });

    try {
      const markup = renderToStaticMarkup(
        createElement(MessageResponse, null, "Use http://localhost:4012/api/v1/mcp as the server address."),
      );

      expect(markup).toContain('href="/api/v1/mcp"');
      expect(markup).not.toContain('href="/en/api/v1/mcp"');
      expect(markup).not.toContain("data-intl-link");
      expect(markup).toContain('target="_blank"');
      expect(markup).toContain(">http://localhost:4012/api/v1/mcp</a>");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders a record link whose label was redacted as a working link", () => {
    for (const label of ["Deal [internal reference]", "[internal reference]", "[internal details] renewal"]) {
      const markup = renderToStaticMarkup(
        createElement(MessageResponse, null, `Record: [${label}](/deals/80000000-0000-4000-8000-000000000003)`),
      );

      expect(markup).toContain('href="/en/deals/80000000-0000-4000-8000-000000000003"');
      expect(markup).toContain(`>${label}</a>`);
      expect(markup).not.toContain("](");
    }
  });

  it("localizes the markdown controls Streamdown renders itself", () => {
    const markup = renderToStaticMarkup(createElement(MessageResponse, null, "```ts\nconst a = 1;\n```"));

    expect(markup).toContain('title="AgentChat.ui.downloadFile"');
    expect(markup).toContain('title="AgentChat.ui.copyCode"');
    expect(markup).not.toContain('title="Download file"');
    expect(markup).not.toContain('title="Copy Code"');
  });
});
