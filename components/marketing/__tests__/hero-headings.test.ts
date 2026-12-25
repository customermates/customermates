import type { AnchorHTMLAttributes } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => createElement("a", props, children),
  usePathname: () => "/",
}));
vi.mock("@/components/marketing/source-badge", () => ({ SourceBadge: () => null }));
vi.mock("@/components/marketing/ai-badge", () => ({ AiBadge: () => null }));

import { HomepageHero } from "@/app/[locale]/(static)/components/homepage-hero";
import { MarketingHero } from "../marketing-hero";

const HERO = { description: "Description", title: "Follow up on every client" };

function headingClasses(html: string): string[] {
  return (/<h1 class="([^"]*)"/u.exec(html)?.[1] ?? "").split(" ");
}

function textOutsideTags(markup: string): string {
  let text = "";
  let insideTag = false;

  for (const character of markup) {
    if (character === "<") insideTag = true;
    else if (character === ">") insideTag = false;
    else if (!insideTag) text += character;
  }

  return text;
}

function headingText(html: string): string {
  const headings = html.match(/<h1\b[\s\S]*?<\/h1>/gu) ?? [];

  expect(headings).toHaveLength(1);

  return textOutsideTags(headings[0] ?? "")
    .replace(/\s+/gu, " ")
    .trim();
}

describe("hero headings", () => {
  it("keeps the whole homepage claim inside one h1 with the template picker and film calls to action", () => {
    const html = renderToStaticMarkup(
      createElement(HomepageHero, {
        heroSection: {
          assurances: {
            database: "Database in Frankfurt",
            noCard: "No credit card",
            sourceAvailable: "Source available",
          },
          badge: "Works with Claude, ChatGPT, Codex and Gemini",
          picker: {
            choices: [
              { label: "Sales leads", template: "sales-pipeline" },
              { label: "Clients", template: "client-tracker" },
              { label: "Website inquiries", template: "form-to-crm" },
              { label: "Bookings", template: "booking-page" },
            ],
            cta: "Start free with {choice}",
            question: "What do you want to follow up on?",
          },
          secondaryCta: { href: "#film", label: "Watch the film" },
          subtitle: "Subtitle",
          title: "Follow up on every client conversation.",
        },
      }),
    );

    expect(headingText(html)).toBe("Follow up on every client conversation.");
    expect(html.slice(0, html.indexOf("<h1"))).toContain('data-consent-keep-clear=""');
    expect(html).toContain('href="#film"');
    expect(html).toContain("Start free with Sales leads");
    expect(html).toContain("job=followup&amp;template=sales-pipeline");
    expect(html).toContain('data-homepage-hero-film=""');
    expect(html).not.toContain("github.com");
  });

  it("keeps the accent phrase of a page inside its one h1", () => {
    const html = renderToStaticMarkup(
      createElement(MarketingHero, {
        description: "Description",
        title: "One price per person.",
        titleAccent: "Start with Pro for 14 days.",
      }),
    );

    expect(headingText(html)).toBe("One price per person. Start with Pro for 14 days.");
    expect(html).toContain('<span class="mk-quiet">Start with Pro for 14 days.</span>');
  });

  it("centres the claim, and sets it smaller at the left once something stands beside it", () => {
    const centred = renderToStaticMarkup(createElement(MarketingHero, HERO));
    const beside = renderToStaticMarkup(createElement(MarketingHero, { ...HERO, visual: createElement("form") }));

    expect(headingClasses(centred)).toContain("mk-hero");
    expect(centred).toContain("text-center");
    expect(centred).not.toContain("lg:grid-cols-2");
    expect(centred).not.toContain('data-particle-mark="off"');

    expect(headingClasses(beside)).toContain("mk-display");
    expect(beside).not.toContain("text-center");
    expect(beside).toContain("lg:grid-cols-2");
    expect(beside).toContain('data-particle-mark="off"');
    expect(beside.indexOf("<form")).toBeGreaterThan(beside.indexOf("Description"));
  });

  it("starts with the title when no line stands above it", () => {
    const plain = renderToStaticMarkup(createElement(MarketingHero, { ...HERO, showOpenSourceBadge: false }));
    const withLine = renderToStaticMarkup(createElement(MarketingHero, { ...HERO, eyebrow: "Templates" }));
    const withChip = renderToStaticMarkup(createElement(MarketingHero, HERO));

    expect(headingClasses(plain)).toEqual(["mk-hero"]);
    expect(headingClasses(withLine)).toEqual(["mk-hero", "mt-3", "sm:mt-6"]);
    expect(headingClasses(withChip)).toEqual(["mk-hero", "mt-3", "sm:mt-4"]);
  });
});
