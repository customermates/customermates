import type { Root } from "react-dom/client";
import type { PublicFormView as PublicFormModel } from "@/features/public-form/public-form.schema";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const translate = vi.hoisted(
  () => (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key),
);

vi.mock("next-intl", () => ({ useTranslations: () => translate }));
vi.mock("next/image", () => ({
  default: ({ alt, src }: { alt: string; src: string }) => createElement("img", { alt, src }),
}));
vi.mock("@/core/utils/public-signup", () => ({ publicSignupHref: () => "/signup?from=form" }));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  reportApplicationError: vi.fn(),
  captureApplicationError: vi.fn(),
}));

import type { RootStore } from "@/core/stores/root.store";

import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { RootStoreContext } from "@/core/stores/root-store.provider";
import { type AnswerField, coerceAnswers } from "@/features/records/record-value-coercion";

import { PublicFormView } from "../public-form-view";

import { NAME_FIELD, NOTE_FIELD, TYPE_ID } from "./public-form-fixtures";

const FORM: PublicFormModel = {
  title: "Contact us",
  description: "We answer within a day.",
  submitLabel: "Send",
  workspaceName: "Acme GmbH",
  locale: null,
  fields: [
    {
      fieldId: NAME_FIELD,
      label: "Name",
      helpText: null,
      required: true,
      valueType: "text",
      multiple: false,
      options: [],
      currency: null,
    },
  ],
  person: { emailLabel: "Email", nameLabel: null },
  consent: { text: "I agree to be contacted.", privacyUrl: "https://example.com/privacy" },
  badge: false,
  renderToken: "render",
  brand: null,
};

let container: HTMLDivElement;
let root: Root;
let navigationGuard: NavigationGuardController;

async function renderView(props: Partial<Parameters<typeof PublicFormView>[0]> = {}) {
  const view = createElement(PublicFormView, { form: FORM, token: "t", locale: "en", embedded: false, ...props });
  await act(async () => {
    root.render(createElement(RootStoreContext.Provider, { value: { navigationGuard } as RootStore }, view));
    await Promise.resolve();
  });
}

const card = () => container.querySelector("[data-public-form-card]");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  navigationGuard = new NavigationGuardController();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("a refresh of the page while a visitor fills in the form", () => {
  const refreshed = () => {
    const refresh = vi.fn();
    act(() => navigationGuard.requestRouteRefreshWhenSafe(refresh));
    return refresh.mock.calls.length > 0;
  };

  function enter(id: string, value: string) {
    act(() => {
      const input = container.querySelector<HTMLInputElement>(`#${id}`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("goes through as long as nothing is typed", async () => {
    await renderView({ demo: true });

    expect(refreshed()).toBe(true);
  });

  it.each(["public-form-email", `public-form-field-${NAME_FIELD}`])("waits once %s is typed", async (id) => {
    await renderView({ demo: true });
    enter(id, "Vera Visitor");

    expect(refreshed()).toBe(false);
  });

  it("leaves the thank-you on the page", async () => {
    const onSubmit = () => Promise.resolve({ status: "submitted" as const, message: "Thank you", redirectUrl: null });
    await renderView({ form: { ...FORM, consent: null }, onSubmit });
    enter("public-form-email", "vera.visitor@synthetic.test");
    enter(`public-form-field-${NAME_FIELD}`, "Vera Visitor");
    await act(async () => {
      container.querySelector("form")?.requestSubmit();
      await Promise.resolve();
    });

    expect(container.querySelector("#public-form-sent-message")?.textContent).toBe("Thank you");
    expect(refreshed()).toBe(false);
  });
});

describe("the text fields of a public form", () => {
  const texts: PublicFormModel = {
    ...FORM,
    person: { emailLabel: "Email", nameLabel: "Your name" },
    consent: null,
    fields: [
      { ...FORM.fields[0], required: false },
      { ...FORM.fields[0], fieldId: NOTE_FIELD, required: false, valueType: "richText" },
    ],
  };
  const locks = () =>
    ["public-form-email", "public-form-name", ...[NAME_FIELD, NOTE_FIELD].map((id) => `public-form-field-${id}`)].map(
      (id) => {
        const field = container.querySelector<HTMLInputElement>(`#${id}`);
        return [field?.disabled, field?.readOnly];
      },
    );

  it("keep the cursor while the answers are sent", async () => {
    await renderView({ form: texts, onSubmit: () => new Promise(() => {}) });
    await act(async () => {
      const email = container.querySelector<HTMLInputElement>("#public-form-email");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(email, "vera@example.com");
      email?.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      container.querySelector("form")?.requestSubmit();
      await Promise.resolve();
    });

    expect(container.querySelector("#public-form-submit")?.textContent).toBe("PublicForm.sending");
    expect(locks()).toEqual(Array(4).fill([false, true]));
  });

  it("are switched off where a form is only shown", async () => {
    await renderView({ form: texts });
    expect(locks()).toEqual(Array(4).fill([true, false]));
  });
});

describe("PublicFormView page", () => {
  it("puts the workspace, the title, the questions, the visible consent text and the button into one card", async () => {
    await renderView();

    const page = card();
    expect(container.querySelectorAll("[data-public-form-card]")).toHaveLength(1);
    expect(page?.querySelector("[data-public-form-workspace]")?.textContent).toContain("A");
    expect(page?.querySelector("[data-public-form-workspace]")?.textContent).toContain(
      'PublicForm.byline:{"workspace":"Acme GmbH"}',
    );
    expect(page?.querySelector("#public-form-title")?.textContent).toBe("Contact us");
    expect(page?.textContent).toContain("We answer within a day.");
    expect(page?.textContent).toContain("Name");
    expect(page?.querySelector("#public-form-consent")).not.toBeNull();
    expect(page?.textContent).toContain("I agree to be contacted.");
    expect(page?.querySelector('a[href="https://example.com/privacy"]')).not.toBeNull();
    expect(page?.querySelector("#public-form-submit")?.textContent).toBe("Send");
  });

  it("shows no badge on a paid plan and the badge outside the card on the free plan", async () => {
    await renderView();
    expect(container.querySelector("#public-form-badge")).toBeNull();

    await renderView({ form: { ...FORM, badge: true } });
    const badge = container.querySelector("#public-form-badge");
    expect(badge).not.toBeNull();
    expect(card()?.contains(badge)).toBe(false);
  });

  it("shows the workspace's logo next to its name and puts the accent colour on the page, not without a brand", async () => {
    await renderView();
    expect(container.querySelector("[data-brand-logo]")).toBeNull();
    expect(container.querySelector<HTMLElement>("#public-form")?.getAttribute("style")).toBeNull();

    await renderView({
      form: { ...FORM, brand: { accentColor: "#fde047", logoUrl: "/api/brand/logo/logo_key_abcdefghijkl" } },
    });
    const page = container.querySelector<HTMLElement>("#public-form");
    const logo = card()?.querySelector<HTMLImageElement>("[data-public-form-workspace] img[data-brand-logo]");
    expect(logo?.getAttribute("src")).toBe("/api/brand/logo/logo_key_abcdefghijkl");
    expect(logo?.alt).toBe("Acme GmbH");
    expect(page?.dataset.brandAccent).toBe("#fde047");
    expect(page?.style.getPropertyValue("--primary")).toBe("#fde047");
    expect(page?.style.getPropertyValue("--primary-foreground")).toBe("black");
    expect(page?.contains(container.querySelector("#public-form-submit"))).toBe(true);
  });

  it("leaves out the workspace line when the workspace has no name", async () => {
    await renderView({ form: { ...FORM, workspaceName: null } });

    expect(container.querySelector("[data-public-form-workspace]")).toBeNull();
    expect(card()).not.toBeNull();
  });
});

describe("PublicFormView done state", () => {
  it("answers a sent form with a friendly done card that keeps the message and the workspace", async () => {
    const onSubmit = vi
      .fn()
      .mockResolvedValue({ status: "submitted", message: "We will call you back.", redirectUrl: null });
    await renderView({ onSubmit });
    const typeInto = (selector: string, value: string) => {
      const input = container.querySelector<HTMLInputElement>(selector);
      if (!input) throw new Error(`${selector} did not render.`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
      act(() => {
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    typeInto("#public-form-email", "ada@example.com");
    typeInto(`#public-form-field-${NAME_FIELD}`, "Ada");
    act(() => container.querySelector<HTMLInputElement>("#public-form-consent")?.click());

    await act(async () => {
      container
        .querySelector<HTMLFormElement>("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(card()?.querySelector("#public-form-sent-title")?.textContent).toBe("PublicForm.sentTitle");
    expect(card()?.querySelector("#public-form-sent-message")?.textContent).toBe("We will call you back.");
    expect(card()?.querySelector("svg")).not.toBeNull();
    expect(card()?.querySelector("[data-public-form-workspace]")).not.toBeNull();
    expect(container.querySelector("#public-form-submit")).toBeNull();
  });

  it("shows the done card of the draft for the preview without sending anything", async () => {
    await renderView({ doneMessage: "Thanks, see you soon." });

    expect(card()?.querySelector("#public-form-sent-message")?.textContent).toBe("Thanks, see you soon.");
    expect(container.querySelector("#public-form-title")).toBeNull();
  });

  it("keeps the preview locked: the form has no submit handler", async () => {
    await renderView({ embedded: true });

    expect(container.querySelector<HTMLButtonElement>("#public-form-submit")?.disabled).toBe(true);
  });
});

describe("PublicFormView answers", () => {
  async function submit() {
    await act(async () => {
      container
        .querySelector<HTMLFormElement>("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  function typeInto(selector: string, value: string) {
    const input = container.querySelector<HTMLInputElement>(selector);
    if (!input) throw new Error(`${selector} did not render.`);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    act(() => {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function fill() {
    typeInto("#public-form-email", "ada@example.com");
    typeInto(`#public-form-field-${NAME_FIELD}`, "Ada");
    act(() => container.querySelector<HTMLInputElement>("#public-form-consent")?.click());
  }

  it("marks required answers and lists every missing one with a link to its field", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const onSubmit = vi.fn();
    await renderView({ onSubmit });
    expect(container.querySelector("#public-form-required-legend")?.textContent).toContain("PublicForm.requiredLegend");

    await submit();

    expect(onSubmit).not.toHaveBeenCalled();
    const summary = container.querySelector("#public-form-error-summary");
    expect(summary?.textContent).toContain('PublicForm.errors.summaryCount:{"count":3}');
    expect([...(summary?.querySelectorAll("a") ?? [])].map((link) => link.getAttribute("href"))).toEqual([
      `#public-form-field-${NAME_FIELD}`,
      "#public-form-email",
      "#public-form-consent",
    ]);
    expect(document.activeElement?.id).toBe(`public-form-field-${NAME_FIELD}`);
  });

  it("keeps the answers and puts the cursor into the one that was not accepted after sending", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const onSubmit = vi.fn().mockResolvedValue({ status: "invalid", errors: { email: "email" } });
    await renderView({ onSubmit });
    fill();
    await submit();

    const email = container.querySelector<HTMLInputElement>("#public-form-email");
    expect(container.querySelector("#public-form-email-error")?.textContent).toBe("PublicForm.errors.email");
    expect(email?.value).toBe("ada@example.com");
    await vi.waitFor(() => expect(document.activeElement).toBe(email));
  });

  it.each([
    ["de", "1.234,50", "1234.50"],
    ["de", "12.500", "12500"],
    ["de", "0,5", "0.5"],
    ["de", "12.5", "12.5"],
    ["en", "12,500", "12500"],
    ["en", "1,234.50", "1234.50"],
    ["fr", "12 500,00", "12500.00"],
    ["fr", "12.500", "12500"],
    ["pl", "12.500", "12500"],
    ["es", "12.500", "12500"],
  ])("stores an amount typed into the %s form as %s with its value %s", async (locale, typed, value) => {
    const amount = { ...FORM.fields[0], fieldId: NOTE_FIELD, valueType: "currency" as const, currency: "EUR" };
    const onSubmit = vi.fn().mockResolvedValue({ status: "submitted", message: "Thanks", redirectUrl: null });
    await renderView({ form: { ...FORM, fields: [...FORM.fields, amount] }, locale, onSubmit });
    fill();
    typeInto(`#public-form-field-${NOTE_FIELD}`, typed);
    await submit();

    const stored = {
      id: NOTE_FIELD,
      typeId: TYPE_ID,
      valueType: "currency",
      required: true,
      options: [],
      format: { currency: "EUR" },
      archived: false,
      behavior: { kind: "input" },
    } satisfies AnswerField;
    expect(
      coerceAnswers(
        [stored].map(({ id, required }) => ({ fieldId: id, required })),
        TYPE_ID,
        [stored],
        onSubmit.mock.calls[0][0].answers,
      ).fields,
    ).toEqual([{ fieldId: NOTE_FIELD, value: { kind: "decimal", value, currency: "EUR" } }]);
    expect(onSubmit.mock.calls[0][0].answers[NAME_FIELD]).toBe("Ada");
  });

  it("offers to send another answer after a sent form", async () => {
    const onSubmit = vi.fn().mockResolvedValue({ status: "submitted", message: "Thanks", redirectUrl: null });
    await renderView({ onSubmit });
    fill();
    await submit();

    act(() => container.querySelector<HTMLButtonElement>("#public-form-send-another")?.click());

    expect(container.querySelector<HTMLInputElement>(`#public-form-field-${NAME_FIELD}`)?.value).toBe("");
    expect(container.querySelector("#public-form-submit")).not.toBeNull();

    fill();
    await submit();
    const [first, second] = onSubmit.mock.calls.map(([input]) => (input as { fillId?: string }).fillId);
    expect(first).toMatch(/^[0-9a-f-]{36}$/u);
    expect(second).toMatch(/^[0-9a-f-]{36}$/u);
    expect(second).not.toBe(first);
  });

  it.each([
    ["is refused", () => Promise.resolve({ status: "blocked" as const })],
    ["does not arrive", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("leads back to the answers when the form %s, and sends them again", async (_title, answer) => {
    const onSubmit = vi
      .fn()
      .mockImplementationOnce(answer)
      .mockResolvedValue({ status: "submitted", message: "Thanks", redirectUrl: null });
    await renderView({ onSubmit });
    fill();
    await submit();
    expect(card()?.querySelector("#public-form-sent-message")?.textContent).toBe("PublicForm.blockedBody");

    act(() => container.querySelector<HTMLButtonElement>("#public-form-back")?.click());

    expect(container.querySelector<HTMLInputElement>("#public-form-email")?.value).toBe("ada@example.com");
    expect(container.querySelector<HTMLInputElement>(`#public-form-field-${NAME_FIELD}`)?.value).toBe("Ada");
    expect(container.querySelector("#public-form-consent")?.getAttribute("aria-checked")).toBe("true");
    await vi.waitFor(() => expect(document.activeElement?.id).toBe("public-form-submit"));

    await submit();
    expect(onSubmit.mock.calls[1]).toEqual(onSubmit.mock.calls[0]);
    expect(card()?.querySelector("#public-form-sent-message")?.textContent).toBe("Thanks");
  });

  it("checks the answers in the demo but sends nothing and says so", async () => {
    await renderView({ demo: true });
    fill();
    await submit();

    expect(card()?.querySelector("[data-public-form-phase]")?.getAttribute("data-public-form-phase")).toBe("demo");
    expect(card()?.querySelector("#public-form-sent-title")?.textContent).toBe("PublicForm.demoTitle");
    expect(card()?.querySelector("#public-form-sent-message")?.textContent).toBe("PublicForm.demoBody");
  });
});
