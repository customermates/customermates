import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../form-context", () => ({
  useAppForm: () => ({
    getError: () => undefined,
    getValue: () => false,
    isLoading: false,
    isReadOnly: false,
    onChange: vi.fn(),
  }),
}));

import { FormCheckbox } from "../form-checkbox";

describe("the name of a box", () => {
  it("can say more than the short label beside it, so boxes of a grid differ", () => {
    const markup = renderToStaticMarkup(
      createElement(FormCheckbox, { ariaLabel: "Contacts — Create", id: "contacts.create", label: "Create" }),
    );

    expect(markup).toContain('aria-label="Contacts — Create"');
    expect(markup).toContain("Create</");
  });
});
