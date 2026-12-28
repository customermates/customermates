import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { FactLine } from "../fact-line";
import { HeadingText } from "../heading-text";

const parts = (markup: string) => [...markup.matchAll(/<span[^>]*>([^<]*)<\/span>/gu)].map(([, text]) => text);
const plain = (markup: string) => markup.replaceAll(/<\/?(?:p|span)\b[^>]*>/gu, "");

describe("words of a heading that stay on one line", () => {
  it("keeps a short word with a hyphen whole and lets a long one break after its second part", () => {
    const text = "Follow-up for B2B-Kunden and the KI-Vertriebsmitarbeiter-Vergleich today";
    const markup = renderToStaticMarkup(createElement(HeadingText, { text }));

    expect(parts(markup)).toEqual(["Follow-up", "B2B-Kunden", "KI-Vertriebsmitarbeiter-"]);
    expect(plain(markup)).toBe(text);
  });

  it("keeps the colon after a word with the word", () => {
    const text = "KI-Wissensdatenbank: was sie kann";
    const markup = renderToStaticMarkup(createElement(HeadingText, { text }));

    expect(parts(markup)).toEqual(["KI-Wissensdatenbank:"]);
    expect(plain(markup)).toBe(text);
  });

  it("lets a long word break whose first part is long too", () => {
    const text = "Kundenbeziehungs-Management";
    expect(renderToStaticMarkup(createElement(HeadingText, { text }))).toBe(text);
  });
});

describe("a line of facts", () => {
  it("breaks between two facts only, and no line begins with the dot", () => {
    const text = "14 days free · No credit card · Cancel anytime";
    const markup = renderToStaticMarkup(createElement(FactLine, { text }));

    expect(parts(markup)).toEqual(["14 days free ·", "No credit card ·", "Cancel anytime"]);
    expect(plain(markup)).toBe(text);
  });
});
