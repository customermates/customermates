import type { PublicFormView } from "@/features/public-form/public-form.schema";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

import { PublicFormFieldInput } from "../public-form-field-input";

type Field = PublicFormView["fields"][number];

const field: Field = {
  fieldId: "topic",
  label: "Topic",
  helpText: null,
  valueType: "text",
  required: true,
  multiple: false,
  options: [
    { id: "sales", label: "Sales" },
    { id: "support", label: "Support" },
  ],
  currency: null,
};

const shown = (overrides: Partial<Field>, error?: "required") =>
  renderToStaticMarkup(
    createElement(PublicFormFieldInput, {
      field: { ...field, ...overrides },
      value: undefined,
      error,
      disabled: false,
      onChange: vi.fn(),
    }),
  );
const invalidParts = (html: string) => html.match(/aria-invalid="true"/gu)?.length ?? 0;

describe("an answer of a public form that is missing", () => {
  it.each([
    ["a text", { valueType: "text" as const }, 1],
    ["a long text", { valueType: "richText" as const }, 1],
    ["a yes or no", { valueType: "boolean" as const }, 1],
    ["one choice", { valueType: "select" as const }, 1],
    ["several choices", { valueType: "select" as const, multiple: true }, 2],
  ])("is marked and said in words: %s", (_name, overrides, parts) => {
    const html = shown(overrides, "required");

    expect(invalidParts(html)).toBe(parts);
    expect(html).toContain('aria-describedby="public-form-field-topic-error"');
    expect(html).toContain("PublicForm.errors.required");
    expect(invalidParts(shown(overrides))).toBe(0);
  });
});
