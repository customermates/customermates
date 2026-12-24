import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SUPPORT_EMAIL } from "@/core/config/brand";

import { Faq, FaqItem } from "../faq";
import { TextWithMailLink } from "../text-with-mail-link";

const ANSWER = `Send your questions to ${SUPPORT_EMAIL}. We answer within a day.`;

function textOf(markup: string) {
  return markup.replace(/<[^>]+>/gu, "");
}

describe("a text that names the support address", () => {
  it("opens a mail to it and may break after the @ sign, nowhere else in the address", () => {
    const markup = renderToStaticMarkup(<TextWithMailLink>{ANSWER}</TextWithMailLink>);
    const [mailbox, host] = SUPPORT_EMAIL.split("@");

    expect(markup).toMatch(new RegExp(`<a [^>]*href="mailto:${SUPPORT_EMAIL}"[^>]*>${mailbox}@<wbr/>${host}</a>`, "u"));
    expect(textOf(markup)).toBe(ANSWER);
  });

  it("stays as it is without the address", () => {
    expect(renderToStaticMarkup(<TextWithMailLink>Usually within 24 hours.</TextWithMailLink>)).toBe(
      "Usually within 24 hours.",
    );
  });

  it("keeps its words in the structured data of a question", () => {
    const markup = renderToStaticMarkup(
      <Faq>
        <FaqItem question="Do I get support?">
          <TextWithMailLink>{ANSWER}</TextWithMailLink>
        </FaqItem>
      </Faq>,
    );
    const schema = JSON.parse(/<script[^>]*>(.+?)<\/script>/u.exec(markup)?.[1] ?? "") as {
      mainEntity: { acceptedAnswer: { text: string } }[];
    };

    expect(schema.mainEntity.map((entry) => entry.acceptedAnswer.text)).toEqual([ANSWER]);
  });
});
