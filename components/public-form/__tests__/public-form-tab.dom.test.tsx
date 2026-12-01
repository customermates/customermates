import type { Root } from "react-dom/client";
import type { PublicFormEditor } from "@/features/public-form/public-form.schema";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastProblem: vi.fn(),
  copy: vi.fn(),
  guard: { register: vi.fn(), unregister: vi.fn() },
  footerDirty: false as boolean,
  footerLabel: undefined as string | undefined,
}));

const translate = vi.hoisted(
  () => (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key),
);

vi.mock("next-intl", () => ({ useTranslations: () => translate }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({
    formatDescriptiveLongDate: (date: Date) => date.toISOString().slice(0, 10),
    formatDescriptiveLongDateTime: (date: Date) => date.toISOString().slice(0, 16),
  }),
}));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => true }));
vi.mock("sonner", () => ({ toast: { success: harness.toastSuccess, error: harness.toastProblem } }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ navigationGuard: harness.guard }),
}));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: harness.toastError }));
vi.mock("@/core/utils/clipboard", () => ({ copyToClipboard: harness.copy }));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  reportApplicationError: vi.fn(),
}));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, href, ...rest }: { children: unknown; href: string }) =>
    createElement("a", { href, ...rest }, children as never),
}));
vi.mock("@/components/shared/copyable-code", () => ({
  CopyableCode: ({ value, id }: { value: string; id?: string }) => createElement("code", { id }, value),
}));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: unknown }) => createElement("div", null, children as never),
  DropdownMenuTrigger: ({ children }: { children: unknown }) => children,
  DropdownMenuContent: ({ children }: { children: unknown }) =>
    createElement("div", { role: "menu" }, children as never),
  DropdownMenuItem: ({ children, onSelect, ...rest }: { children: unknown; onSelect: () => void }) =>
    createElement("button", { ...rest, onClick: onSelect }, children as never),
}));
vi.mock("@/components/forms/form-footer-actions", () => ({
  FormFooterActions: ({
    dirty,
    creating,
    saving,
    saveLabel,
    onSave,
  }: {
    dirty: boolean;
    creating: boolean;
    saving: boolean;
    saveLabel?: string;
    onSave: () => void;
  }) => {
    harness.footerDirty = dirty;
    harness.footerLabel = saveLabel;
    return createElement("button", {
      id: "footer-save",
      disabled: (!creating && !dirty) || saving,
      onClick: () => onSave(),
    });
  },
}));

import { PublicFormTab } from "../public-form-tab";
import { PublicFormTabStore } from "../public-form-tab.store";

import {
  COMPANY_FIELD,
  FORM_ID,
  NAME_FIELD,
  NOTE_FIELD,
  TYPE_ID,
  editor,
  rule,
  savedForm,
} from "./public-form-fixtures";

let container: HTMLDivElement;
let root: Root;

function build(data: PublicFormEditor = editor({ form: savedForm() }), rules = [rule()]) {
  const actions = {
    loadEditor: vi.fn().mockResolvedValue({ ok: true, data }),
    save: vi.fn().mockResolvedValue({ ok: true, data: {} }),
    loadRules: vi.fn().mockResolvedValue({ ok: true, data: { items: rules } }),
  };
  return { actions, store: new PublicFormTabStore(TYPE_ID, actions) };
}

async function settle() {
  for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
}

async function renderTab(built = build()) {
  await act(async () => {
    root.render(createElement(PublicFormTab, { store: built.store, onClose: vi.fn() }));
    await settle();
  });
  return built;
}

function field<T extends HTMLElement>(selector: string): T {
  const found = container.querySelector<T>(selector);
  if (!found) throw new Error(`${selector} did not render.`);
  return found;
}

function click(selector: string) {
  act(() => field<HTMLButtonElement>(selector).click());
}

function type(selector: string, value: string) {
  const input = field<HTMLInputElement | HTMLTextAreaElement>(selector);
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const openSetting = (key: string) => click(`#public-form-setting-${key}`);
const openQuestion = (fieldId: string) => click(`#public-form-builder-field-${fieldId}-toggle`);
const previewTitle = () => container.querySelector("#public-form-preview #public-form-title")?.textContent;
const questions = () =>
  [...container.querySelectorAll<HTMLElement>("#public-form-fields [data-question]")].map((row) =>
    row.getAttribute("data-question"),
  );

function choose(text: string) {
  const target = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (item) => item.textContent === text,
  );
  if (!target) throw new Error(`Tab ${text} did not render.`);
  act(() => {
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  });
}

const showPreview = () => choose("PublicForm.builder.sectionPreview");
const showEditor = () => choose("PublicForm.builder.viewEdit");

async function save() {
  await act(async () => {
    field<HTMLButtonElement>("#footer-save").click();
    await settle();
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.clearAllMocks();
  harness.copy.mockResolvedValue(true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("PublicFormTab layout", () => {
  it("puts the status and the link first, then the questions, then the settings as one-line rows", async () => {
    await renderTab();

    const layout = field("[data-form-layout]");
    expect(layout.getAttribute("data-form-layout")).toBe("single");
    const order = ["#public-form-status", "#public-form-section-fields", "#public-form-settings"].map((selector) =>
      [...layout.querySelectorAll("*")].indexOf(field(selector)),
    );
    expect(order).toEqual([...order].sort((left, right) => left - right));
    expect(field("#public-form-link").textContent).toBe(savedForm().url);
    expect(container.querySelector("#public-form-title-input")).toBeNull();
    expect(field("#public-form-setting-page").textContent).toContain("Contact us");
  });

  it("shows the preview instead of the editor and goes back, on every screen size", async () => {
    await renderTab();
    expect(container.querySelector("[data-form-preview-frame]")).toBeNull();

    showPreview();
    expect(previewTitle()).toBe("Contact us");
    expect(container.querySelector("#public-form-status")).toBeNull();

    showEditor();
    expect(container.querySelector("[data-form-preview-frame]")).toBeNull();
    expect(container.querySelector("#public-form-status")).not.toBeNull();
  });

  it("says why the form cannot be edited instead of showing the editor", async () => {
    await renderTab(build(editor({ allowed: false, reason: "permissionDenied" })));

    expect(field("#public-form-blocked").textContent).toBe("PublicForm.builder.permissionDenied");
    expect(container.querySelector("[data-form-layout]")).toBeNull();
  });
});

describe("PublicFormTab a new form", () => {
  it("is not live and has no link or switch until it is published", async () => {
    await renderTab(build(editor()));

    expect(field("#public-form-status").getAttribute("data-form-state")).toBe("draft");
    expect(field("#public-form-status").textContent).toContain("PublicForm.builder.notLiveTitle");
    expect(container.querySelector("#public-form-link")).toBeNull();
    expect(container.querySelector("#public-form-enabled")).toBeNull();
    expect(harness.footerLabel).toBe("PublicForm.builder.publish");
    expect(field<HTMLButtonElement>("#footer-save").disabled).toBe(false);
  });

  it("publishes on the first save, turned on, and then says it is live", async () => {
    const built = build(editor());
    built.actions.loadEditor
      .mockResolvedValueOnce({ ok: true, data: editor() })
      .mockResolvedValue({ ok: true, data: editor({ form: savedForm() }) });
    const { actions, store } = await renderTab(built);

    await save();

    expect(actions.save.mock.calls[0][0]).toMatchObject({ typeId: TYPE_ID, enabled: true });
    expect(harness.toastSuccess).toHaveBeenCalledWith("PublicForm.builder.published");
    expect(store.justPublished).toBe(true);
    expect(field("#public-form-status").getAttribute("data-form-state")).toBe("live");
    expect(field("#public-form-published").textContent).toBe("PublicForm.builder.publishedNotice");
    expect(field("#public-form-link").textContent).toBe(savedForm().url);
    expect(harness.footerLabel).toBeUndefined();
  });
});

describe("PublicFormTab live preview", () => {
  it("updates the preview as the title is typed", async () => {
    await renderTab();

    openSetting("page");
    type("#public-form-title-input", "Talk to us");
    showPreview();

    expect(previewTitle()).toBe("Talk to us");
  });

  it("updates the question label, the help text and the button label in the preview", async () => {
    await renderTab();

    openQuestion(NAME_FIELD);
    type(`#public-form-builder-field-${NAME_FIELD}-label`, "Your full name");
    openSetting("page");
    type("#public-form-submit-label", "Go");
    showPreview();

    const preview = field("#public-form-preview");
    expect(preview.textContent).toContain("Your full name");
    expect(preview.querySelector("#public-form-submit")?.textContent).toBe("Go");
  });

  it("turns the consent line on with one switch and shows it in the preview", async () => {
    await renderTab();
    openSetting("consent");
    click("#public-form-consent-enabled");
    expect(field("#public-form-setting-consent").textContent).toContain("PublicForm.builder.consentOn");

    showPreview();
    expect(field("#public-form-preview #public-form-consent")).not.toBeNull();
    expect(field("#public-form-preview").textContent).toContain("PublicForm.builder.consentDefault");

    showEditor();
    click("#public-form-consent-enabled");
    showPreview();
    expect(container.querySelector("#public-form-preview #public-form-consent")).toBeNull();
  });

  it("shows the done message of the draft in the preview and goes back to the form", async () => {
    await renderTab();

    openSetting("after");
    type("#public-form-success-message", "We will call you back.");
    showPreview();
    choose("PublicForm.builder.sectionPreviewDone");

    expect(field("#public-form-preview #public-form-sent-message").textContent).toBe("We will call you back.");
    expect(container.querySelector("#public-form-preview #public-form-title")).toBeNull();

    choose("PublicForm.builder.sectionPreviewForm");
    expect(previewTitle()).toBe("Contact us");
  });
});

describe("PublicFormTab questions", () => {
  it("lists only the questions on the form, in their order, with their required state", async () => {
    await renderTab();

    expect(questions()).toEqual([NOTE_FIELD, NAME_FIELD]);
    expect(field(`#public-form-builder-field-${NAME_FIELD}`).textContent).toContain(
      "PublicForm.builder.requiredByList",
    );
    expect(field(`#public-form-builder-field-${NOTE_FIELD}`).textContent).toContain("PublicForm.builder.optional");
    expect(field("#public-form-question-count").textContent).toBe(
      'PublicForm.builder.questionCount:{"count":2,"total":3}',
    );
  });

  it("adds a field from the menu at the end of the questions and opens it", async () => {
    const { store } = await renderTab();

    click(`[data-add-question="${COMPANY_FIELD}"]`);

    expect(questions()).toEqual([NOTE_FIELD, NAME_FIELD, COMPANY_FIELD]);
    expect(container.querySelector(`#public-form-builder-field-${COMPANY_FIELD}-label`)).not.toBeNull();
    expect(store.config?.fields.map((entry) => entry.fieldId)).toEqual([NOTE_FIELD, NAME_FIELD, COMPANY_FIELD]);
  });

  it("removes a question but never one the list requires", async () => {
    await renderTab();

    openQuestion(NAME_FIELD);
    expect(container.querySelector(`#public-form-builder-field-${NAME_FIELD}-remove`)).toBeNull();
    expect(field<HTMLButtonElement>(`#public-form-builder-field-${NAME_FIELD}-required`).disabled).toBe(true);

    openQuestion(NOTE_FIELD);
    click(`#public-form-builder-field-${NOTE_FIELD}-remove`);
    expect(questions()).toEqual([NAME_FIELD]);
  });

  it("reorders the questions with the arrows and shows the new order in the preview", async () => {
    await renderTab();
    const questionsInPreview = () =>
      [...container.querySelectorAll<HTMLLabelElement>("#public-form-preview label")]
        .filter((label) => label.htmlFor !== "public-form-website")
        .map((label) => (label.textContent ?? "").replace(/\*$/u, ""));

    openQuestion(NAME_FIELD);
    click(`#public-form-builder-field-${NAME_FIELD} button[aria-label="PublicForm.builder.moveUp"]`);
    expect(questions()).toEqual([NAME_FIELD, NOTE_FIELD]);

    showPreview();
    expect(questionsInPreview()).toEqual(["Name", "Note"]);
  });
});

describe("PublicFormTab save and the enabled switch", () => {
  it("keeps save off until something changes and saves the switch with the draft", async () => {
    const { actions } = await renderTab();
    expect(field<HTMLButtonElement>("#footer-save").disabled).toBe(true);

    click("#public-form-enabled");
    expect(field("#public-form-status").getAttribute("data-form-state")).toBe("paused");
    expect(field<HTMLButtonElement>("#footer-save").disabled).toBe(false);

    await save();

    expect(actions.save).toHaveBeenCalledOnce();
    expect(actions.save.mock.calls[0][0]).toMatchObject({ id: FORM_ID, enabled: false });
    expect(harness.toastSuccess).toHaveBeenCalledWith("PublicForm.builder.saved");
    expect(actions.loadEditor).toHaveBeenCalledTimes(2);
  });

  it("copies the link and shows the embed code on request", async () => {
    await renderTab();
    expect(container.querySelector("#public-form-embed")).toBeNull();

    await act(async () => {
      field<HTMLButtonElement>("#public-form-copy-link").click();
      await settle();
    });
    expect(harness.copy).toHaveBeenCalledWith(savedForm().url);
    expect(harness.toastSuccess).toHaveBeenCalledWith("PublicForm.dialog.linkCopied");

    click("#public-form-embed-toggle");
    expect(field("#public-form-embed").textContent).toBe("<iframe></iframe>");
  });

  it("reports a refused save and keeps the edits", async () => {
    const { actions, store } = await renderTab();
    actions.save.mockResolvedValue({ ok: false, error: { errors: ["no"] } });
    openSetting("page");
    type("#public-form-title-input", "Talk to us");

    await save();

    expect(harness.toastError).toHaveBeenCalledOnce();
    expect(harness.toastSuccess).not.toHaveBeenCalled();
    expect(store.edited).toBe(true);
  });
});

describe("PublicFormTab unsaved edits", () => {
  it("counts an edited draft as unsaved even while it cannot be saved, so closing asks first", async () => {
    const { store } = await renderTab();
    expect(harness.footerDirty).toBe(false);

    openSetting("page");
    type("#public-form-title-input", "");

    expect(store.config).toBeNull();
    expect(harness.footerDirty).toBe(true);
  });

  it("says what is missing when Publish is pressed on a draft that cannot be saved", async () => {
    const { actions } = await renderTab(build(editor()));
    openSetting("page");
    type("#public-form-title-input", "");

    await save();

    expect(actions.save).not.toHaveBeenCalled();
    expect(harness.toastProblem).toHaveBeenCalledExactlyOnceWith("PublicForm.builder.incomplete");
  });

  it("registers with the navigation guard while it is open, so the automation links ask before leaving", async () => {
    const { store } = await renderTab();
    expect(harness.guard.register).toHaveBeenCalledExactlyOnceWith(store);

    act(() => root.render(createElement("div")));

    expect(harness.guard.unregister).toHaveBeenCalledExactlyOnceWith(store);
  });
});

describe("PublicFormTab when the list changed", () => {
  it("tells the owner which required field was added and that saving applies it", async () => {
    const base = editor({ form: savedForm() });
    const fields = base.fields.map((entry) =>
      entry.label === "Company" ? { ...entry, required: true, mustInclude: true } : entry,
    );
    await renderTab(build({ ...base, fields }));

    const notice = field("#public-form-repairs").textContent ?? "";
    expect(notice).toContain('PublicForm.builder.repairsAdded:{"fields":"Company"}');
    expect(notice).toContain("PublicForm.builder.repairsSave");
    expect(field<HTMLButtonElement>("#footer-save").disabled).toBe(false);
  });

  it("tells the owner that the person was switched off and what left the form, without the stale person controls", async () => {
    const saved = savedForm();
    const form = savedForm({
      config: {
        ...saved.config,
        fields: [
          ...saved.config.fields,
          { fieldId: "60000000-0000-4000-8000-000000000099", label: "Budget", helpText: null, required: false },
        ],
        person: {
          typeId: "40000000-0000-4000-8000-000000000002",
          relationshipId: "70000000-0000-4000-8000-000000000001",
          emailLabel: "Email",
          nameLabel: null,
          nameFieldId: null,
        },
      },
    });
    await renderTab(build(editor({ form, peopleLists: [] })));

    const notice = field("#public-form-repairs").textContent ?? "";
    expect(notice).toContain("PublicForm.builder.repairsPersonDropped");
    expect(notice).toContain('PublicForm.builder.repairsDropped:{"fields":"Budget"}');
    expect(container.querySelector("#public-form-person-question")).toBeNull();
    openSetting("person");
    expect(container.querySelector("#public-form-person-unavailable")).not.toBeNull();
    showPreview();
    expect(container.querySelector("#public-form-preview #public-form-email")).toBeNull();
    expect(field<HTMLButtonElement>("#footer-save").disabled).toBe(false);
  });

  it("shows no name field when the stored person has none and the chosen one when it has", async () => {
    const person = {
      typeId: "40000000-0000-4000-8000-000000000002",
      relationshipId: "70000000-0000-4000-8000-000000000001",
      emailLabel: "Email",
      nameLabel: "Your name",
      nameFieldId: null as string | null,
    };
    const lists = [
      {
        ...editor().peopleLists[0],
        nameFields: [
          { fieldId: "60000000-0000-4000-8000-000000000004", label: "Full name", primary: true },
          { fieldId: "60000000-0000-4000-8000-000000000005", label: "Nickname", primary: false },
        ],
      },
    ];
    const withPerson = (nameFieldId: string | null) =>
      editor({
        form: savedForm({ config: { ...savedForm().config, person: { ...person, nameFieldId } } }),
        peopleLists: lists,
      });

    const empty = await renderTab(build(withPerson(null)));

    expect(field("#public-form-person-question").textContent).toContain("Email");
    openSetting("person");
    expect(field("#public-form-person-name-field").textContent).toBe("");
    expect(empty.store.config?.person?.nameFieldId).toBeNull();
    expect(harness.footerDirty).toBe(false);

    act(() => root.unmount());
    root = createRoot(container);
    await renderTab(build(withPerson("60000000-0000-4000-8000-000000000005")));

    openSetting("person");
    expect(field("#public-form-person-name-field").textContent).toBe("Nickname");
  });

  it("shows a required field no form can ask for and the submissions that could not be saved", async () => {
    await renderTab(
      build(
        editor({
          form: savedForm(),
          blockingFields: ["Contract file"],
          failures: { count: 3, lastAt: "2026-11-12T09:00:00.000Z" },
        }),
      ),
    );

    expect(field("#public-form-blocking-fields").textContent).toContain(
      'PublicForm.builder.blockingFields:{"fields":"Contract file"}',
    );
    expect(field("#public-form-failed-submissions").textContent).toBe(
      'PublicForm.builder.failedSubmissions:{"count":3,"date":"2026-11-12"}',
    );
  });

  it("lists the submissions of people already in the list with their answers and a link to the existing record", async () => {
    const duplicate = {
      id: "70000000-0000-4000-8000-000000000001",
      submittedAt: "2026-11-12T09:30:00.000Z",
      recordId: "70000000-0000-4000-8000-000000000002",
      answers: [
        { label: "Email", value: "ada@example.com" },
        { label: "Message", value: "Please call me back" },
      ],
    };
    await renderTab(build(editor({ form: savedForm(), duplicates: { count: 4, items: [duplicate] } })));

    const section = field("#public-form-duplicates");
    expect(section.textContent).toContain('PublicForm.builder.duplicatesIntro:{"count":4}');
    const row = field(`[data-form-duplicate="${duplicate.id}"]`);
    expect(row.textContent).toContain("2026-11-12T09:30");
    expect([...row.querySelectorAll("dt")].map((item) => item.textContent)).toEqual(["Email", "Message"]);
    expect([...row.querySelectorAll("dd")].map((item) => item.textContent)).toEqual([
      "ada@example.com",
      "Please call me back",
    ]);
    expect(row.querySelector("a")?.getAttribute("href")).toBe(`/records/${TYPE_ID}/${duplicate.recordId}`);
    expect(row.querySelector("a")?.textContent).toBe("PublicForm.builder.duplicateOpenRecord");
  });

  it("shows no notice for a form that still fits its list", async () => {
    await renderTab();

    expect(container.querySelector("#public-form-duplicates")).toBeNull();
    expect(container.querySelector("#public-form-repairs")).toBeNull();
    expect(container.querySelector("#public-form-blocking-fields")).toBeNull();
    expect(container.querySelector("#public-form-failed-submissions")).toBeNull();
  });
});

describe("PublicFormTab after submit", () => {
  it("summarises the chain in its row and links each listening automation and the add link when opened", async () => {
    await renderTab();

    expect(field("#public-form-setting-after").textContent).toContain(
      'PublicForm.afterSubmit.createRecord:{"list":"Leads"}',
    );
    openSetting("after");
    const chain = field("#public-form-after-submit-chain");
    expect(chain.textContent).toContain('PublicForm.afterSubmit.createRecord:{"list":"Leads"}');
    expect(chain.textContent).toContain('PublicForm.afterSubmit.notify:{"who":"Test User"}');
    expect(field("[data-after-submit-rule]").getAttribute("href")).toBe(
      "/automations?open=80000000-0000-4000-8000-000000000001",
    );
    expect(field("#public-form-add-automation").getAttribute("href")).toBe(
      `/automations?new=formSubmitted&typeId=${TYPE_ID}&sourceId=${FORM_ID}`,
    );
  });

  it("adds the person step when the person is switched on", async () => {
    await renderTab();

    openSetting("person");
    click("#public-form-person-enabled");
    openSetting("after");

    expect(field("#public-form-after-submit-chain").textContent).toContain(
      'PublicForm.afterSubmit.person:{"list":"People"}',
    );
    expect(field("#public-form-person-question")).not.toBeNull();
  });

  it("says that no automation reacts yet and still offers to add one", async () => {
    await renderTab(build(editor({ form: savedForm() }), []));

    expect(field("#public-form-setting-after").textContent).toContain("PublicForm.builder.noAutomations");
    openSetting("after");
    expect(field("#public-form-after-submit-rules").textContent).toContain("PublicForm.afterSubmit.noRules");
    expect(container.querySelector("[data-after-submit-rule]")).toBeNull();
    expect(container.querySelector("#public-form-add-automation")).not.toBeNull();
  });

  it("keeps the done message and the chain in one row", async () => {
    await renderTab();

    const rows = [...container.querySelectorAll("#public-form-settings li > button")].map((row) => row.id);
    expect(rows).toEqual([
      "public-form-setting-page",
      "public-form-setting-person",
      "public-form-setting-consent",
      "public-form-setting-after",
    ]);
    expect(field("#public-form-setting-after").textContent).toContain("Thanks");
    openSetting("after");
    expect(field("#public-form-success-message")).not.toBeNull();
    expect(field("#public-form-after-submit-chain")).not.toBeNull();
  });
});

describe("PublicFormTab status", () => {
  it("counts the submissions of this form, not of the whole workspace", async () => {
    const form = savedForm({
      submissionCount: 3,
      usage: { submissionsThisMonth: 41, monthlyLimit: null, badge: false },
    });
    await renderTab(build(editor({ form })));

    expect(field("#public-form-usage").textContent).toContain('PublicForm.builder.submissions:{"count":3}');
    expect(field("#public-form-usage").textContent).not.toContain("41");
  });

  it("names the workspace quota separately on a limited plan", async () => {
    const form = savedForm({ submissionCount: 3, usage: { submissionsThisMonth: 41, monthlyLimit: 50, badge: true } });
    await renderTab(build(editor({ form })));

    expect(field("#public-form-usage").textContent).toContain('PublicForm.builder.submissions:{"count":3}');
    expect(field("#public-form-usage").textContent).toContain(
      'PublicForm.builder.usageLimited:{"count":41,"limit":50}',
    );
  });

  it("shows the long link on one truncated line and keeps the full address in its tooltip", async () => {
    await renderTab();

    const link = field("#public-form-link");
    expect(link.getAttribute("title")).toBe(savedForm().url);
    expect(link.getAttribute("data-value")).toBe(savedForm().url);
    expect(link.className).toContain("min-w-0");
    expect(link.querySelector("span")?.className).toContain("truncate");
  });
});
