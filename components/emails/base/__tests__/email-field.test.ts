import { render } from "@react-email/render";
import { createElement } from "react";
import { describe, expect, it } from "vitest";

import { EmailField } from "../email-field";

describe("EmailField", () => {
  it("keeps the label on a line of its own in the text part of a mail", async () => {
    const text = await render(createElement(EmailField, { label: "From" }, "Jane Doe"), { plainText: true });

    expect(text.split(/\n+/u)).toEqual(["From", "Jane Doe"]);
  });
});
