import type { ComponentType, ReactElement } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const form = vi.hoisted(() => ({ isReadOnly: false }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("../form-context", () => ({
  useAppForm: () => ({
    getError: () => undefined,
    getValue: (key: string) => (key === "permission" ? true : key === "readAccess" ? "all" : undefined),
    isLoading: false,
    isReadOnly: form.isReadOnly,
    onChange: vi.fn(),
  }),
}));

import { FormCheckbox } from "../form-checkbox";
import { FormRadioGroup } from "../form-radio-group";

const render = (component: unknown, props: Record<string, unknown>) =>
  renderToStaticMarkup(createElement(component as ComponentType<Record<string, unknown>>, props) as ReactElement);

beforeEach(() => {
  form.isReadOnly = false;
});

describe("locked choice controls", () => {
  it("disables a locked checkbox instead of marking it read-only", () => {
    form.isReadOnly = true;
    const locked = render(FormCheckbox, { id: "permission", label: "Create", disabled: true });
    const readOnly = render(FormCheckbox, { id: "permission", label: "Create" });

    expect(locked).toMatch(/<button[^>]*role="checkbox"[^>]*disabled=""/);
    expect(locked).not.toContain("aria-readonly");
    expect(locked).toContain('data-state="checked"');
    expect(readOnly).toContain('aria-readonly="true"');
    expect(readOnly).not.toMatch(/<button[^>]*role="checkbox"[^>]*disabled=""/);
  });

  it("disables every option of a locked radio group and keeps the chosen value", () => {
    form.isReadOnly = true;
    const options = [
      { value: "all", label: "All" },
      { value: "none", label: "None" },
    ];
    const locked = render(FormRadioGroup, { id: "readAccess", ariaLabel: "Read access", options, disabled: true });
    const readOnly = render(FormRadioGroup, { id: "readAccess", ariaLabel: "Read access", options });

    const radios = locked.match(/<button[^>]*role="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(2);
    for (const radio of radios) expect(radio).toContain('disabled=""');
    expect(radios.find((radio) => radio.includes('value="all"'))).toContain('aria-checked="true"');
    expect(locked).not.toContain("aria-readonly");
    expect(readOnly).toContain('aria-readonly="true"');
    expect(readOnly).not.toContain('disabled=""');
  });
});
