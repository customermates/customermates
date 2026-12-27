import type { ReactNode } from "react";

import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/i18n/locales/en.json";
import rawIndex from "@/features/templates/bundles/index.json";
import type { TemplateIndex } from "@/features/templates/template-index.types";

const BASELINE: TemplateIndex = (rawIndex as unknown as TemplateIndex).map((entry) => ({
  ...entry,
  locales: Object.fromEntries(
    Object.entries(entry.locales).map(([code, text]) => [code, { ...text, publication: "none" as const }]),
  ),
}));

import { renderAsync } from "./render-async";

const state = vi.hoisted(() => ({ index: [] as unknown[] }));

vi.mock("next/navigation", () => ({
  notFound: (): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: (argument: string | { namespace: string }) =>
    Promise.resolve(
      createTranslator({
        locale: "en",
        messages: en,
        namespace: typeof argument === "string" ? argument : argument.namespace,
      } as never),
    ),
}));
vi.mock("@/features/templates/template-index", () => ({
  getTemplateIndex: () => state.index,
  getTemplateIndexEntry: (slug: string) => (state.index as { slug: string }[]).find((entry) => entry.slug === slug),
}));
vi.mock("@/features/templates/template-deployment", () => ({
  pagePublicationOptions: () => ({ deployment: "cloud" }),
}));
vi.mock("@/app/components/footer/footer", () => ({ Footer: () => null }));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/chip/app-chip", () => ({
  AppChip: ({ children }: { children: ReactNode }) => <span data-chip="">{children}</span>,
}));
vi.mock("@/components/marketing/page-updated-at", () => ({ PageUpdatedAt: () => null }));
vi.mock("@/components/marketing/hero-particle-field", () => ({ HeroParticleField: () => null }));
vi.mock("@/components/marketing/product-demo", () => ({ buildProductDemoUrl: () => "https://demo.example/dashboard" }));
vi.mock("@/core/fumadocs/source", () => ({
  featurePagesSource: {
    getPage: ([slug]: string[]) =>
      slug === "contact-management" ? { data: { featureName: "Contact management" } } : undefined,
  },
  forPagesSource: {
    getPage: ([slug]: string[]) => (slug === "real-estate" ? { data: { industryName: "Real estate" } } : undefined),
  },
}));
vi.mock("../template-copy-prompt", () => ({
  TemplateCopyPrompt: ({ prompt }: { prompt: string }) => <pre data-prompt="">{prompt}</pre>,
}));
vi.mock("../template-copy-button", () => ({
  TemplateCopyButton: ({ label, value }: { label: string; value: string }) => (
    <button data-copy={value.split("\n")[0]}>{label}</button>
  ),
}));
vi.mock("../template-gallery", () => ({
  TemplateGallery: ({
    items,
    labels,
  }: {
    items: { slug: string; name: string; href: string }[];
    labels: { open: string };
  }) => (
    <ul data-gallery="">
      {items.map((item) => (
        <li key={item.slug} data-slug={item.slug}>
          <a href={item.href}>{item.name}</a>

          {labels.open}
        </li>
      ))}
    </ul>
  ),
}));

import { SwitchKit } from "../switch-kit";
import { TemplateDetail } from "../template-detail";
import { TemplateProofBlock } from "../template-proof-block";
import { TemplateHub } from "../template-hub";

function publish(
  slug: string,
  locale: string,
  publication: "indexed" | "noindex" | "none",
  index: TemplateIndex = BASELINE,
) {
  return index.map((entry) =>
    entry.slug === slug
      ? { ...entry, locales: { ...entry.locales, [locale]: { ...entry.locales[locale], publication } } }
      : entry,
  );
}

const textOf = (html: string) => html.replace(/<[^>]+>/gu, "");

beforeEach(() => {
  state.index = [...BASELINE];
});

describe("the templates hub", () => {
  it("answers 404 while no template has a page", async () => {
    await expect(TemplateHub({ locale: "en" })).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("lists indexed and noindex pages, with the headline, the trial hint and the structured data", async () => {
    state.index = publish("sales-pipeline", "en", "noindex", publish("client-tracker", "en", "indexed"));

    const html = await renderAsync(await TemplateHub({ locale: "en" }));

    expect(html).toContain("Paste a template.");
    expect(html).toContain("Your AI agent builds the CRM.");
    expect(html).toContain('data-slug="client-tracker"');
    expect(html).toContain('href="/templates/client-tracker"');
    expect(html).toContain('data-slug="sales-pipeline"');
    expect(html).not.toContain('data-slug="real-estate-pipeline"');
    expect(html).toContain('"@type":"ItemList"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain("/auth/signup");
  });

  it("says on a card what a click does: it opens the template and copies nothing", async () => {
    state.index = publish("client-tracker", "en", "indexed");

    const html = await renderAsync(await TemplateHub({ locale: "en" }));

    expect(/<li data-slug="client-tracker">.*?<\/li>/su.exec(html)?.[0]).toContain("Open template");
  });
});

describe("a template page", () => {
  beforeEach(() => {
    state.index = publish("client-tracker", "en", "indexed");
  });

  async function detail(slug = "client-tracker", visibility: "indexed" | "noindex" = "indexed") {
    return renderAsync(await TemplateDetail({ locale: "en", slug, visibility }));
  }

  it("answers the job in the headline and the first paragraph", async () => {
    const html = await detail();

    expect(html).toContain("<h1");
    expect(html).toContain("Know who to call next: a client tracker your AI agent builds in your CRM");
    expect(html).toContain("A client tracker is a list with one row per client, one owner and a dated next step");
  });

  it("makes the free trial with the template the primary call to action", async () => {
    expect(await detail()).toContain('href="/auth/signup?template=client-tracker"');
  });

  it("shows the three steps, one prompt that leans to the cloud and the honest limits", async () => {
    const html = await detail();

    expect(html).toContain("Start free");
    expect(html).toContain("This template is set up in your new workspace in about a minute.");
    expect(html).toContain("Paste the prompt into your AI agent");
    expect(html).toContain("Approve the plan");
    expect(html.match(/data-prompt=""/gu)).toHaveLength(1);
    expect(html).toContain("/auth/signup?template=client-tracker");
    expect(html).toContain("Running your own instance? The same prompt works there.");
    expect(html).not.toContain("Self-hosted");
    expect(html).toContain("It is not an invoicing, quoting or time-tracking tool.");
  });

  it("puts no signup address into the prompt and asks the agent to fill the lists from connected accounts", async () => {
    const prompt = /<pre data-prompt="">([\s\S]*?)<\/pre>/u.exec(await detail())?.[1] ?? "";

    expect(prompt).toContain("## 1. Your workspace");
    expect(prompt).not.toContain("signup");
    expect(prompt).not.toContain("template=");
    expect(prompt).toContain("Fill the lists from my connected accounts");
    expect(prompt).toContain("contact details field (field type channels");
  });

  it("keeps the steps on the rail of the shared process steps so the line runs through the numbers", async () => {
    const html = await detail();
    const steps = /<ol[^>]*data-process-steps="true"[^>]*>/u.exec(html)?.[0] ?? "";

    expect(steps).toContain("fd-steps");
    expect(steps).not.toMatch(/\bps-\d/u);
  });

  it("shows what the template creates, the routine, the knowledge pages and the follow-up rules", async () => {
    const html = await detail();

    expect(html).toContain('data-template-list="clients"');
    expect(html).toContain('data-template-stage="clients.status"');
    expect(textOf(html)).toContain("The weekly 15-minute client review");
    expect(html).toContain("Client tracker playbook");
    expect(html).toContain('data-template-rules=""');
    expect(html).toContain("Tell the owner that an Action is overdue");
  });

  it("lists the sources with their checked-on date and links the paired page", async () => {
    const html = await detail();

    expect(html).toContain("capsulecrm.com");
    expect(html).toContain("Checked on");
    expect(html).toContain('href="/features/contact-management"');
  });

  it("emits an FAQ with FAQPage structured data and a WebPage entry", async () => {
    const html = await detail();

    expect(html).toContain("What belongs in a client tracker?");
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('"@type":"WebPage"');
    expect(html).toContain('"dateModified":"2026-11-12T00:00:00.000Z"');
  });

  it("emits no HowTo data, which Google no longer documents or shows", async () => {
    expect(await detail()).not.toContain('"@type":"HowTo"');
  });

  it("says on the card of a related template that a click opens it, not that it copies a prompt", async () => {
    state.index = publish("creative-bookings", "en", "indexed", publish("client-tracker", "en", "indexed"));

    const card = /<li data-template-card="creative-bookings".*?<\/li>/su.exec(await detail())?.[0];

    expect(card).toContain('href="/templates/creative-bookings"');
    expect(card).toContain("Open template");
    expect(card).not.toContain("Copy prompt");
  });

  it("offers no related templates on a noindex page", async () => {
    state.index = publish("sales-pipeline", "en", "noindex", publish("client-tracker", "en", "indexed"));

    expect(await detail("sales-pipeline", "noindex")).not.toContain('id="related"');
  });

  it("answers 404 for a locale without page text", async () => {
    await expect(TemplateDetail({ locale: "xx", slug: "client-tracker", visibility: "indexed" })).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK;404",
    );
  });
});

describe("the proof block", () => {
  it("renders nothing while no template is paired with the page in the locale", async () => {
    expect(await renderAsync(await TemplateProofBlock({ locale: "xx", path: "/features/contact-management" }))).toBe(
      "",
    );
  });

  it("shows the template, what it sets up, a copy button and a link to its page", async () => {
    state.index = publish("client-tracker", "en", "indexed");

    const html = await renderAsync(await TemplateProofBlock({ locale: "en", path: "/features/contact-management" }));

    expect(textOf(html)).toContain("Start from a ready-made template");
    expect(html).toContain("Client tracker");
    expect(html).toContain("Sets up");
    expect(html).toContain("Clients, Contacts, Actions");
    expect(html).toContain('data-copy="# Client tracker"');
    expect(html).toContain('href="/templates/client-tracker"');
  });

  it("links to the noindex page of a template that has no indexable page", async () => {
    state.index = publish("client-tracker", "en", "noindex");

    const html = await renderAsync(await TemplateProofBlock({ locale: "en", path: "/features/contact-management" }));

    expect(html).toContain('data-template-proof-card="client-tracker"');
    expect(html).toContain('href="/templates/client-tracker"');
  });

  it("shows the template without a link where it has no page", async () => {
    state.index = publish("client-tracker", "en", "none");

    const html = await renderAsync(await TemplateProofBlock({ locale: "en", path: "/features/contact-management" }));

    expect(html).toContain('data-template-proof-card="client-tracker"');
    expect(html).toContain('data-copy="# Client tracker"');
    expect(html).not.toContain('href="/templates/client-tracker"');
  });

  it("renders nothing for a page that no template names", async () => {
    state.index = publish("client-tracker", "en", "indexed");

    expect(await renderAsync(await TemplateProofBlock({ locale: "en", path: "/for/astronauts" }))).toBe("");
  });
});

describe("the switch kit", () => {
  it("shows what moves, how to export and what does not travel for a tool", async () => {
    const html = await renderAsync(await SwitchKit({ tool: "notion" }));

    expect(html).toContain("Switch kit: Notion");
    expect(html).toContain("What moves");
    expect(html).toContain("Open the database, choose the three-dot menu");
    expect(html).toContain("What does not travel");
    expect(html).toContain("Export steps checked on");
  });

  it("rejects a tool it has no copy for", async () => {
    await expect(SwitchKit({ tool: "excel-sheet" })).rejects.toThrow("Unknown switch kit tool");
  });
});
