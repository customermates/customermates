import { render } from "@react-email/render";
import { createElement } from "react";
import { describe, expect, it } from "vitest";

import { EmailField } from "../email-field";
import { EmailText } from "../email-text";

const textOf = (element: Parameters<typeof render>[0]) => render(element, { plainText: true });

describe("EmailField", () => {
  it("keeps the label on a line of its own in the text part of a mail", async () => {
    const text = await textOf(createElement(EmailField, { label: "From" }, "Jane Doe"));

    expect(text.split(/\n+/u)).toEqual(["From", "Jane Doe"]);
  });

  it("keeps the lines of a message in both parts of a mail", async () => {
    const message = "Hello,\n\ntwo questions:\n1. the price\n2. the import";
    const field = createElement(EmailField, { label: "Message" }, message);

    expect(await textOf(field)).toContain(message);
    expect(await render(field)).toContain("Hello,<br/><br/>two questions:<br/>1. the price<br/>2. the import");
  });

  it("reads the line breaks of Windows too", async () => {
    expect(await textOf(createElement(EmailField, { label: "Message" }, "one\r\ntwo"))).toContain("one\ntwo");
  });
});

describe("EmailText", () => {
  it("puts the name below the greeting at the end of a mail", async () => {
    const signoff = "Kind regards,\nthe team";

    expect(await textOf(createElement(EmailText, { preLine: true }, signoff))).toBe(signoff);
    expect(await textOf(createElement(EmailText, null, signoff))).toBe("Kind regards, the team");
  });
});
