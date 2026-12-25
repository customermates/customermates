import type { ComponentType, ReactElement } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const form = vi.hoisted(() => ({
  errors: {} as Record<string, string[]>,
  values: {} as Record<string, unknown>,
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/components/shared/use-navigate-to-href", () => ({
  useNavigateToHref: () => vi.fn(),
}));

vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatDecimalForEditing: String, dateFormatMap: {}, dateTimeFormatMap: {} }),
}));

vi.mock("@/components/ui/calendar", () => ({
  Calendar: () => null,
  focusCalendarDay: vi.fn(),
}));

vi.mock("../form-context", () => ({
  useAppForm: () => ({
    getError: (key: string) => form.errors[key],
    getValue: (key: string) => form.values[key],
    isLoading: false,
    isReadOnly: false,
    onChange: vi.fn(),
  }),
}));

import { FormRecordTypeIcon } from "@/components/records/form-record-type-icon";

import { FormAccentColor } from "../form-accent-color";
import { FormAutocomplete } from "../form-autocomplete";
import { FormCheckbox } from "../form-checkbox";
import { FormDecimalInput } from "../form-decimal-input";
import { FormFormattedText } from "../form-formatted-text";
import { FormInput } from "../form-input";
import { FormInputChips } from "../form-input-chips";
import { FormIsoDatePicker } from "../form-iso-date-picker";
import { FormIsoDateRangePicker } from "../form-iso-date-range-picker";
import { FormNumberInput } from "../form-number-input";
import { FormRadioGroup } from "../form-radio-group";
import { FormSelect } from "../form-select";
import { FormSelectChip } from "../form-select-chip";
import { FormSwitch } from "../form-switch";
import { FormTextarea } from "../form-textarea";

const FIELD = { id: "field", inputId: "dom-field", label: "Field" };
const OPTION_LIST = {
  items: [],
  children: () => createElement("span"),
  renderValue: () => null,
};

const FIELDS: { name: string; component: unknown; props?: Record<string, unknown>; domId?: string; hint?: string }[] = [
  { name: "FormInput", component: FormInput, hint: "description" },
  { name: "FormTextarea", component: FormTextarea },
  { name: "FormSelect", component: FormSelect, props: { items: [] }, hint: "description" },
  { name: "FormSelectChip", component: FormSelectChip, props: { items: [], translateFn: String } },
  { name: "FormAutocomplete", component: FormAutocomplete, props: OPTION_LIST },
  { name: "FormAutocomplete with many values", component: FormAutocomplete, props: { ...OPTION_LIST, multiple: true } },
  { name: "FormAutocomplete inside a popover", component: FormAutocomplete, props: { ...OPTION_LIST, inline: true } },
  { name: "FormInputChips", component: FormInputChips, props: { arrayMode: true, value: [] } },
  { name: "FormNumberInput", component: FormNumberInput, domId: "field" },
  { name: "FormDecimalInput", component: FormDecimalInput },
  { name: "FormFormattedText", component: FormFormattedText },
  { name: "FormIsoDatePicker", component: FormIsoDatePicker, hint: "description" },
  {
    name: "FormIsoDatePicker inside a popover",
    component: FormIsoDatePicker,
    props: { inline: true },
    hint: "description",
  },
  { name: "FormIsoDateRangePicker", component: FormIsoDateRangePicker },
  { name: "FormIsoDateRangePicker inside a popover", component: FormIsoDateRangePicker, props: { inline: true } },
  { name: "FormSwitch", component: FormSwitch },
  { name: "FormCheckbox", component: FormCheckbox },
  { name: "FormRadioGroup", component: FormRadioGroup, props: { options: [] }, domId: "field" },
  {
    name: "FormAccentColor",
    component: FormAccentColor,
    props: { idPrefix: "dom-field", editable: true },
    hint: "hint",
  },
  { name: "FormRecordTypeIcon", component: FormRecordTypeIcon },
];

const HINTED = FIELDS.filter((field) => field.hint);

function render({ component, props }: (typeof FIELDS)[number], extra: Record<string, unknown> = {}): string {
  const element = createElement(component as ComponentType<Record<string, unknown>>, { ...FIELD, ...props, ...extra });
  return renderToStaticMarkup(element as ReactElement);
}

function describedBy(markup: string): string[] {
  const invalid = markup.match(/<[a-z]+[^>]*(?:aria|data)-invalid="true"[^>]*>/g) ?? [];
  return invalid.map((tag) => /aria-describedby="([^"]*)"/.exec(tag)?.[1] ?? "").filter(Boolean);
}

function wrongWithoutReason(markup: string): string[] {
  const wrong = markup.match(/<[a-z]+[^>]*aria-invalid="true"[^>]*>/g) ?? [];
  return wrong.filter((tag) => !tag.includes("aria-describedby="));
}

beforeEach(() => {
  form.errors = {};
  form.values = {};
});

describe("form field errors", () => {
  it.each(FIELDS)("$name says in words what is wrong and names the text on the control", (field) => {
    form.errors = { field: ["Enter a value."] };
    const markup = render(field);
    const errorId = `${field.domId ?? "dom-field"}-error`;

    expect(markup).toContain(`id="${errorId}" role="alert">Enter a value.</p>`);
    expect(describedBy(markup)).toContain(errorId);
    expect(wrongWithoutReason(markup)).toEqual([]);
  });

  it.each(FIELDS)("$name shows no error text while it is valid", (field) => {
    const markup = render(field);

    expect(markup).not.toContain('role="alert"');
    expect(markup).not.toContain('-invalid="true"');
  });

  it.each(HINTED)("$name keeps its hint below the error and names both", (field) => {
    form.errors = { field: ["Enter a value."] };
    const markup = render(field, { [field.hint as string]: "Shown on deals" });

    expect(markup.indexOf("Enter a value.")).toBeLessThan(markup.indexOf("Shown on deals"));
    expect(markup).toContain('id="dom-field-hint">Shown on deals</p>');
    expect(describedBy(markup)).toContain("dom-field-error dom-field-hint");
  });

  it.each(HINTED)("$name shows its hint while it is valid", (field) => {
    const markup = render(field, { [field.hint as string]: "Shown on deals" });

    expect(markup).toContain("Shown on deals");
    expect(markup).toContain('aria-describedby="dom-field-hint"');
  });

  it.each([
    { name: "FormInput", component: FormInput },
    { name: "FormTextarea", component: FormTextarea },
  ])("$name puts the caller's own check before the message of the form", (field) => {
    form.errors = { field: ["Enter a value."] };
    const markup = render(field, { error: "This is not a valid color." });

    expect(markup).toContain("This is not a valid color.");
    expect(markup).not.toContain("Enter a value.");
  });

  it.each([
    { name: "FormInput", component: FormInput },
    { name: "FormTextarea", component: FormTextarea },
  ])("$name marks its label for the caller's own check too", (field) => {
    expect(render(field, { error: "This is not a valid color." })).toMatch(/<label[^>]*text-destructive/);
    expect(render(field)).not.toMatch(/<label[^>]*text-destructive/);
  });

  it.each([
    { name: "FormInput", component: FormInput },
    { name: "FormTextarea", component: FormTextarea },
    { name: "FormFormattedText", component: FormFormattedText },
  ])("$name without a frame of its own indents the words below it like its text", (field) => {
    form.errors = { field: ["Enter a value."] };
    const indented = /<div class="[^"]*\bpx-3\b[^"]*"><p[^>]*role="alert">Enter a value\./;

    expect(render(field, { flush: true })).toMatch(indented);
    expect(render(field)).not.toMatch(indented);
  });

  it("names the wrong entries of a list below the field", () => {
    form.values = { field: ["not-an-email", "person@example.com", "neither"] };
    form.errors = { "field[0]": ["Enter an email address."], "field[2]": ["Enter an email address."] };
    const markup = render({ name: "FormInputChips", component: FormInputChips, props: { arrayMode: true } });

    expect(markup.match(/Enter an email address\./g)).toHaveLength(1);
    expect(markup).toContain('id="dom-field-error" role="alert"');
  });
});
