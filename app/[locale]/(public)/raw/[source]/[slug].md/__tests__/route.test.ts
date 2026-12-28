import type { NextRequest } from "next/server";

import { describe, expect, it, vi } from "vitest";

import type { env } from "@/env";

import { generateOpenApiSpec } from "@/core/openapi/openapi-spec";
import { WEBHOOK_EVENTS } from "@/features/webhook/webhook-event-registry";
import { CONTENT_LOCALES } from "@/i18n/locale-registry";

vi.mock("@/env", async (importOriginal) => {
  const actual = await importOriginal<{ env: typeof env }>();
  return { env: { ...actual.env, BASE_URL: "https://crm.example.com" } };
});

import { GET } from "../route";

async function getRaw(locale: string, source: string, slug: string) {
  const response = await GET(new Request(`https://crm.example.com/${locale}/raw/${source}/${slug}`) as NextRequest, {
    params: Promise.resolve({ locale, slug, source }),
  });
  return { location: response.headers.get("location"), status: response.status, text: await response.text() };
}

describe("raw markdown twin route", () => {
  it.each(CONTENT_LOCALES)(
    "expands the install snippets with the runtime address and the key placeholder the prose names (%s)",
    async (locale) => {
      const { status, text } = await getRaw(locale, "docs", "connect-cli.md");

      expect(status).toBe(200);
      expect(text).not.toContain("<McpInstallSnippet");
      expect(text).toContain("claude mcp add --transport http customermates https://crm.example.com/api/v1/mcp");
      expect(text).toContain('--header "x-api-key: YOUR_KEY"');
      expect(text).toContain("`YOUR_KEY`");
      expect(text).not.toContain("<your-api-key>");
    },
  );

  it("serves agent-ready markdown: a title heading, no frontmatter and no MDX components", async () => {
    const { text } = await getRaw("en", "docs", "mcp.md");

    expect(text.startsWith("# ")).toBe(true);
    expect(text).not.toMatch(/^title:/m);
    expect(text).not.toMatch(/<\/?(Steps|Step|Faq|FaqItem)\b/);
    expect(text).not.toContain("{/*");
  });

  it.each(CONTENT_LOCALES)(
    "serves REST operation twins that name the endpoint, without an APIPage stub or a build-time origin (%s)",
    async (locale) => {
      const { status, text } = await getRaw(locale, "openapi", "mutateRecord.md");

      expect(status).toBe(200);
      expect(text.startsWith("# Create, update, delete or link records\n")).toBe(true);
      expect(text).toContain("**Endpoint:** `POST /api/v1/records/mutate`, operationId `mutateRecord`.");
      expect(text).toContain("Parameters and schemas: `/api/v1/openapi`.");
      expect(text).not.toContain("<APIPage");
      expect(text).not.toContain("{/*");
      expect(text).not.toMatch(/https?:\/\//);
    },
  );

  it("serves webhook twins that name the event and how it is delivered", async () => {
    const { status, text } = await getRaw("en", "openapi", "record_created.md");

    expect(status).toBe(200);
    expect(text).toContain(
      "**Webhook:** `record.created`, sent as `POST` to your webhook URL, operationId `record_created`.",
    );
    expect(text).not.toContain("`contactCreated`");
    expect(text).not.toContain("<APIPage");
  });

  it.each(CONTENT_LOCALES)("names every webhook twin by the event a subscription uses (%s)", async (locale) => {
    const operationIds = Object.values(generateOpenApiSpec().webhooks ?? {}).map(
      (entry) => (entry as { post?: { operationId?: string } }).post?.operationId ?? "",
    );
    const named: string[] = [];

    for (const operationId of operationIds) {
      const { status, text } = await getRaw(locale, "openapi", `${operationId}.md`);
      const marker = "**Webhook:** `";
      const start = text.indexOf(marker);

      expect(status, operationId).toBe(200);
      expect(start, operationId).toBeGreaterThan(-1);
      named.push(text.slice(start + marker.length, text.indexOf("`", start + marker.length)));
    }

    expect(named.sort()).toEqual([...WEBHOOK_EVENTS].sort());
  });

  it("leads the markdown of a retired docs page to the markdown of the page that took over", async () => {
    const { location, status } = await getRaw("de", "docs", "integrations-intro.md");

    expect(status).toBe(308);
    expect(location).toBe("/de/raw/docs/mcp.md");
  });

  it.each([
    ["en", "docs", "does-not-exist.md"],
    ["en", "docs", "comparison.md"],
    ["en", "blog", "connect-cli.md"],
    ["xx", "docs", "connect-cli.md"],
    ["en", "docs", "constructor.md"],
  ])("answers 404 for %s/%s/%s", async (locale, source, slug) => {
    const { status } = await getRaw(locale, source, slug);

    expect(status).toBe(404);
  });
});
