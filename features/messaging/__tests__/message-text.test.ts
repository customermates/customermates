import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MessageText } from "../message-text";

const markupOf = (text: string) => renderToStaticMarkup(createElement(MessageText, { text }));

describe("a link in the text of a message", () => {
  it.each([
    ["See https://example.org/offer.", "https://example.org/offer"],
    ["Our offer (https://example.org/offer).", "https://example.org/offer"],
    ["Our offer [https://example.org/offer]", "https://example.org/offer"],
    ["Our offer <https://example.org/offer>", "https://example.org/offer"],
    ['Our offer "https://example.org/offer", as agreed', "https://example.org/offer"],
    ["Our offer “https://example.org/offer”", "https://example.org/offer"],
    ["Unser Angebot „https://example.org/offer“.", "https://example.org/offer"],
    ["Notre offre «https://example.org/offer»", "https://example.org/offer"],
    ["https://example.org/wiki/Offer_(contract)", "https://example.org/wiki/Offer_(contract)"],
    ["(https://example.org/wiki/Offer_(contract))", "https://example.org/wiki/Offer_(contract)"],
    ["https://example.org/offers?ids[]", "https://example.org/offers?ids[]"],
  ])("opens the address that %s names", (text, address) => {
    const links = [...markupOf(text).matchAll(/href="([^"]*)"/gu)].map(([, href]) => href);

    expect(links).toEqual([address]);
  });

  it("keeps the marks around the link in the text", () => {
    const text = "Unser Angebot („https://example.org/offer“), gültig bis Mai.";

    expect(markupOf(text).replace(/<[^>]+>/gu, "")).toBe(text);
  });
});
