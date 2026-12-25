import type { ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

import { LinkCard } from "../link-card";

function show(card: ReactNode) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(card);
  return host;
}

describe("a card that leads to another page", () => {
  it("is one link, and its heading is the name of the link", () => {
    const card = show(
      <LinkCard foot="Two pages" heading="h3" href="/blog/notice" meta="1 March" text="What applies." title="Notice" />,
    );
    const links = [...card.querySelectorAll("a")];

    expect(links.map((link) => [link.getAttribute("href"), link.textContent])).toEqual([["/blog/notice", "Notice"]]);
    expect(links[0]?.parentElement?.tagName).toBe("H3");
    expect(card.textContent).toBe("1 MarchNoticeWhat applies.Two pages");
  });

  it("shows an arrow beside the title only where no line stands above it", () => {
    const arrows = (card: ReactNode) => show(card).querySelectorAll("h2 svg").length;

    expect(arrows(<LinkCard heading="h2" href="/features/tasks" title="Tasks" />)).toBe(1);
    expect(arrows(<LinkCard heading="h2" href="/features/tasks" meta="Features" title="Tasks" />)).toBe(0);
  });

  it("leaves no gap for a line that is missing", () => {
    const card = show(<LinkCard heading="h2" href="/features/tasks" text="" title="Tasks" />);

    expect([...(card.firstElementChild?.children ?? [])].map(({ tagName }) => tagName)).toEqual(["H2"]);
  });

  it("cuts a text after three lines, unless the card shows the whole text", () => {
    const text = (card: ReactNode) => show(card).querySelector("p")?.className;

    expect(text(<LinkCard heading="h2" href="/blog/a" text="Long" title="A" />)).toContain("line-clamp-3");
    expect(text(<LinkCard wholeText heading="h2" href="/blog/a" text="Long" title="A" />)).not.toContain("line-clamp");
  });
});
