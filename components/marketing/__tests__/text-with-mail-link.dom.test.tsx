import type { ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SUPPORT_EMAIL } from "@/core/config/brand";

import { Faq, FaqItem } from "../faq";
import { TextWithMailLink } from "../text-with-mail-link";

const ANSWER = `Send your questions to ${SUPPORT_EMAIL}. We answer within a day.`;

function pageWith(content: ReactNode) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(content);
  return host;
}

describe("a text that names the support address", () => {
  it("opens a mail to it and may break after the @ sign, nowhere else in the address", () => {
    const page = pageWith(<TextWithMailLink>{ANSWER}</TextWithMailLink>);
    const links = [...page.querySelectorAll("a")];
    const [mailbox, host] = SUPPORT_EMAIL.split("@");

    expect(links.map((link) => [link.getAttribute("href"), link.innerHTML])).toEqual([
      [`mailto:${SUPPORT_EMAIL}`, `${mailbox}@<wbr>${host}`],
    ]);
    expect(page.textContent).toBe(ANSWER);
  });

  it("stays as it is without the address", () => {
    const page = pageWith(<TextWithMailLink>Usually within 24 hours.</TextWithMailLink>);

    expect(page.innerHTML).toBe("Usually within 24 hours.");
  });

  it("keeps its words in the structured data of a question", () => {
    const page = pageWith(
      <Faq>
        <FaqItem question="Do I get support?">
          <TextWithMailLink>{ANSWER}</TextWithMailLink>
        </FaqItem>
      </Faq>,
    );
    const schema = JSON.parse(page.querySelector("script")?.textContent ?? "") as {
      mainEntity: { acceptedAnswer: { text: string } }[];
    };

    expect(schema.mainEntity.map((entry) => entry.acceptedAnswer.text)).toEqual([ANSWER]);
  });
});
