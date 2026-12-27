import type { Locator, Page, Route } from "@playwright/test";
import type { Client } from "pg";

import { randomUUID } from "node:crypto";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import { postOk, readModel } from "./api";
import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
import { isRefreshOf, requestEnd } from "./page-refreshes";
import { switchTabAndReturn } from "./tabs";
import { openShareMenu } from "./top-bar";
import { anonymous } from "./view-sharing-helpers";
import { expectHydrated } from "./workspace-switching";

const builder = englishMessages.PublicForm.builder;
const afterSubmit = englishMessages.PublicForm.afterSubmit;

async function openPublicForm(page: Page) {
  await openShareMenu(page);
  await page.locator("[data-share-public-form]").click();
  const dialog = page.locator("#public-form-dialog");
  await expect(dialog.locator("#public-form-tab #public-form-status")).toBeVisible();
  return dialog;
}

async function openSetting(dialog: Locator, key: string) {
  const row = dialog.locator(`#public-form-setting-${key}`);
  if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
}

async function showView(dialog: Locator, view: "edit" | "preview") {
  await dialog.locator(`#public-form-view-tab-${view}`).click();
  await expect(dialog.locator(`#public-form-view-tab-${view}`)).toHaveAttribute("aria-selected", "true");
}

// A list can require a field only while every one of its records has a value for it, and the workspace of a browser
// test holds one organization. So the field arrives the way it does in a workspace with data: as an optional field,
// then the existing records get a value, then the field becomes required. It has no default value at any point.
async function requireNewTextField(
  page: Page,
  database: Client,
  companyId: string,
  field: { id: string; typeId: string; label: string; multiple: boolean; position: number },
) {
  const { typeId } = field;
  const put = async (required: boolean) => {
    const applied = await postOk(page, "/api/v1/model/apply", {
      expectedRevision: (await readModel(database, companyId)).revision,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "putField",
          field: { ...field, valueType: "text", behavior: { kind: "input" }, required, options: [] },
        },
      ],
    });
    expect(applied).toMatchObject({ status: "completed" });
  };

  await put(false);
  const { revision } = await readModel(database, companyId);
  const records = await database.query<{ id: string; version: number }>(
    'SELECT id, version FROM "CrmRecord" WHERE "companyId"=$1 AND "typeId"=$2',
    [companyId, typeId],
  );
  for (const record of records.rows)
    await postOk(page, "/api/v1/records/mutate", {
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
      mutation: {
        action: "update",
        ref: { typeId, recordId: record.id },
        expectedVersion: record.version,
        fields: [
          {
            fieldId: field.id,
            value: field.multiple
              ? { kind: "textList", value: ["Filled in before"] }
              : { kind: "text", value: "Filled in before" },
          },
        ],
      },
    });
  await put(true);
}

test("builds a new form in one column, sees the preview follow every change, publishes it and only then gets the link", async ({
  page,
  companyId,
}) => {
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 1280, height: 1000 });
  const typeId = presetId(companyId, "organization");

  await page.goto(companyPath(companyId, `/records/${typeId}`));
  const dialog = await openPublicForm(page);

  const tab = dialog.locator("#public-form-tab");
  await expect(tab.locator("[data-form-layout]")).toHaveAttribute("data-form-layout", "single");
  await expect(tab.locator("#public-form-status")).toHaveAttribute("data-form-state", "draft");
  await expect(tab.locator("#public-form-status")).toContainText(builder.notLiveTitle);
  await expect(tab.locator("#public-form-link")).toHaveCount(0);
  await expect(tab.locator("#public-form-enabled")).toHaveCount(0);
  await expect(dialog.locator("#public-form-save")).toHaveText(builder.publish);
  await expect(dialog.locator("#public-form-save")).toBeEnabled();

  await openSetting(dialog, "page");
  await tab.locator("#public-form-title-input").fill("Talk to us");
  await tab.locator("#public-form-submit-label").fill("Go");
  await openSetting(dialog, "consent");
  await tab.locator("#public-form-consent-enabled").click();
  await tab.locator("#public-form-privacy-url").fill("https://example.com/privacy");
  await openSetting(dialog, "after");
  await tab.locator("#public-form-success-message").fill("We will call you back.");

  await showView(dialog, "preview");
  const preview = dialog.locator("#public-form-preview");
  await expect(preview.locator("#public-form-title")).toHaveText("Talk to us");
  await expect(preview.locator("#public-form-submit")).toHaveText("Go");
  await expect(preview.locator("#public-form-consent")).toBeVisible();
  await expect(preview).toContainText(builder.consentDefault);
  await expect(dialog.locator("#public-form-preview-tab-done")).toHaveText(builder.sectionPreviewDone);
  await dialog.locator("#public-form-preview-tab-done").click();
  await expect(dialog.locator("#public-form-preview #public-form-sent-message")).toHaveText("We will call you back.");
  await dialog.locator("#public-form-preview-tab-form").click();
  await expect(preview.locator("#public-form-title")).toHaveText("Talk to us");
  await showView(dialog, "edit");

  await expect(tab.locator("#public-form-setting-after")).toContainText(afterSubmit.title);
  await openSetting(dialog, "after");
  const chain = tab.locator("#public-form-section-after-submit");
  await expect(chain.locator("#public-form-after-submit-chain")).toContainText(
    afterSubmit.createRecord.split("{list}")[0].trim(),
  );
  await expect(chain.locator("#public-form-add-automation")).toHaveAttribute(
    "href",
    new RegExp(`/automations\\?new=formSubmitted&typeId=${typeId}$`, "u"),
  );

  await page.keyboard.press("Escape");
  const discard = page.getByRole("alertdialog");
  await expect(discard).toBeVisible();
  await expect(discard).toContainText(englishMessages.Common.navigationGuard.message);
  await discard.locator("#discard-changes-cancel").click();
  await expect(discard).toHaveCount(0);
  await expect(tab).toBeVisible();
  await openSetting(dialog, "page");
  await expect(tab.locator("#public-form-title-input")).toHaveValue("Talk to us");

  await dialog.locator("#public-form-save").click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(builder.published);
  await expect(tab.locator("#public-form-status")).toHaveAttribute("data-form-state", "live");
  await expect(tab.locator("#public-form-published")).toHaveText(builder.publishedNotice);
  await expect(dialog.locator("#public-form-link")).toHaveAttribute("data-value", /\/f\/[0-9a-f]{64}$/u);
  await expect(dialog.locator("#public-form-turn-off")).toHaveCount(0);
  await openSetting(dialog, "after");
  await expect(dialog.locator("#public-form-add-automation")).toHaveAttribute(
    "href",
    new RegExp(`sourceId=[0-9a-f-]{36}$`, "u"),
  );

  await page.keyboard.press("Escape");
  await expect(page.locator("[role='alertdialog']")).toHaveCount(0);
  await expect(dialog).toHaveCount(0);

  expect(errors).toEqual([]);
});

test("says that the list gained a required field, asks before that change or an incomplete edit is dropped and applies it on save", async ({
  page,
  database,
  companyId,
}) => {
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 1280, height: 1000 });
  const typeId = presetId(companyId, "organization");
  const storedFieldIds = async () =>
    (
      await database.query<{ config: { fields: Array<{ fieldId: string }> } }>(
        'SELECT config FROM "PublicForm" WHERE "companyId"=$1 AND "typeId"=$2',
        [companyId, typeId],
      )
    ).rows[0]?.config.fields.map((field) => field.fieldId);

  await page.goto(companyPath(companyId, `/records/${typeId}`));
  const openFormTab = () => openPublicForm(page);

  // A saved form that fits its list shows no notice.
  let dialog = await openFormTab();
  let tab = dialog.locator("#public-form-tab");
  await openSetting(dialog, "page");
  await tab.locator("#public-form-title-input").fill("Talk to us");
  await dialog.locator("#public-form-save").click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(builder.published);
  await expect(dialog.locator("#public-form-link")).toHaveAttribute("data-value", /\/f\/[0-9a-f]{64}$/u);
  await expect(tab.locator("#public-form-repairs")).toHaveCount(0);

  // An incomplete edit cannot be saved, but closing the form still asks first.
  await openSetting(dialog, "page");
  await tab.locator("#public-form-title-input").fill("");
  await dialog.locator("#public-form-save").click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: builder.incomplete })).toBeVisible();
  await page.keyboard.press("Escape");
  const discard = page.getByRole("alertdialog");
  await expect(discard).toContainText(englishMessages.Common.navigationGuard.message);
  await discard.locator("#discard-changes-cancel").click();
  await expect(discard).toHaveCount(0);
  await expect(tab.locator("#public-form-title-input")).toHaveValue("");
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog").locator("#discard-changes").click();
  await expect(dialog).toHaveCount(0);
  dialog = await openFormTab();
  tab = dialog.locator("#public-form-tab");
  await openSetting(dialog, "page");
  await expect(tab.locator("#public-form-title-input")).toHaveValue("Talk to us");

  // The list gains a required field without a default value after the form was saved.
  const budgetCode = randomUUID();
  await requireNewTextField(page, database, companyId, {
    id: budgetCode,
    typeId,
    label: "Budget code",
    multiple: false,
    position: 100,
  });
  expect(await storedFieldIds()).not.toContain(budgetCode);

  await page.reload();
  dialog = await openFormTab();
  tab = dialog.locator("#public-form-tab");
  const notice = tab.locator("#public-form-repairs");
  await expect(notice).toContainText(builder.repairsAdded.replace("{fields}", "Budget code"));
  await expect(notice).toContainText(builder.repairsSave);
  await expect(dialog.locator(`#public-form-fields [data-question="${budgetCode}"]`)).toBeVisible();
  await showView(dialog, "preview");
  await expect(dialog.locator(`#public-form-preview [data-field-id="${budgetCode}"]`)).toBeVisible();
  await showView(dialog, "edit");

  // The added question is an unsaved change: leaving asks first, and Cancel keeps it.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toContainText(englishMessages.Common.navigationGuard.message);
  await page.getByRole("alertdialog").locator("#discard-changes-cancel").click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(notice).toBeVisible();
  expect(await storedFieldIds()).not.toContain(budgetCode);

  await dialog.locator("#public-form-save").click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: builder.saved }).last()).toBeVisible();
  await expect(notice).toHaveCount(0);
  await expect.poll(storedFieldIds).toContain(budgetCode);

  await page.keyboard.press("Escape");
  await expect(page.locator("[role='alertdialog']")).toHaveCount(0);
  await expect(dialog).toHaveCount(0);

  expect(errors).toEqual([]);
});

test("switches a form off although its list now requires a field no form can ask for, and lists a duplicate submission with its answers", async ({
  page,
  database,
  companyId,
}) => {
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 1280, height: 1000 });
  const typeId = presetId(companyId, "organization");
  const storedForm = async () =>
    (
      await database.query<{ id: string; enabled: boolean }>(
        'SELECT id, enabled FROM "PublicForm" WHERE "companyId"=$1 AND "typeId"=$2',
        [companyId, typeId],
      )
    ).rows[0];

  await page.goto(companyPath(companyId, `/records/${typeId}`));
  const openFormTab = () => openPublicForm(page);

  let dialog = await openFormTab();
  await openSetting(dialog, "page");
  await dialog.locator("#public-form-tab #public-form-title-input").fill("Talk to us");
  await dialog.locator("#public-form-save").click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(builder.published);
  await expect.poll(async () => (await storedForm())?.enabled).toBe(true);
  const form = await storedForm();

  // The list gains a required field that a form cannot ask for: several text values, no default value.
  await requireNewTextField(page, database, companyId, {
    id: randomUUID(),
    typeId,
    label: "Contract files",
    multiple: true,
    position: 101,
  });

  // Someone whose email address already has a record sent the form again; the answers are kept on the submission.
  const existing = (
    await database.query<{ id: string }>('SELECT id FROM "CrmRecord" WHERE "companyId"=$1 AND "typeId"=$2 LIMIT 1', [
      companyId,
      typeId,
    ])
  ).rows[0];
  await database.query(
    'INSERT INTO "PublicFormSubmission" (id, "companyId", "formId", outcome, "recordId", answers) VALUES ($1, $2, $3, $4, $5, $6::jsonb)',
    [
      randomUUID(),
      companyId,
      form.id,
      "duplicate",
      existing?.id ?? null,
      JSON.stringify([
        { fieldId: null, label: "Email", value: "ada@example.com" },
        { fieldId: null, label: "Message", value: "Please call me back" },
      ]),
    ],
  );

  await page.reload();
  dialog = await openFormTab();
  const tab = dialog.locator("#public-form-tab");
  await expect(tab.locator("#public-form-blocking-fields")).toContainText("Contract files");

  // The duplicate shows with its answers and, when the record still exists, a link to it.
  const duplicates = tab.locator("#public-form-duplicates");
  await expect(duplicates).toContainText(builder.duplicatesTitle);
  const row = duplicates.locator("[data-form-duplicate]").first();
  await expect(row).toContainText("ada@example.com");
  await expect(row).toContainText("Please call me back");
  if (existing)
    await expect(row.getByRole("link", { name: builder.duplicateOpenRecord })).toHaveAttribute(
      "href",
      new RegExp(`/records/${typeId}/${existing.id}$`, "u"),
    );

  // Switching off is saved although the form could not be saved as a live form any more.
  await tab.locator("#public-form-enabled").click();
  await dialog.locator("#public-form-save").click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: builder.saved }).last()).toBeVisible();
  await expect.poll(async () => (await storedForm())?.enabled).toBe(false);

  expect(errors).toEqual([]);
});

test("keeps the long public link on one line in the builder and the share menu, and the toast off the footer, at every width", async ({
  page,
  companyId,
}) => {
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  const typeId = presetId(companyId, "organization");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(companyPath(companyId, `/records/${typeId}`));

  let dialog = await openPublicForm(page);
  await dialog.locator("#public-form-save").click();
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: builder.published }).last();
  await expect(toast).toBeVisible();
  await expect
    .poll(async () => {
      const [toastBox, saveBox] = await Promise.all([
        toast.boundingBox(),
        dialog.locator("#public-form-save").boundingBox(),
      ]);
      return Boolean(toastBox && saveBox && toastBox.y + toastBox.height <= saveBox.y);
    })
    .toBe(true);
  const link = dialog.locator("#public-form-link");
  const url = (await link.getAttribute("data-value")) ?? "";
  expect(url).toMatch(/\/f\/[0-9a-f]{64}$/u);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  const fitsOnOneLine = (locator: Locator) =>
    locator.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        oneLine: style.whiteSpace === "nowrap" && style.textOverflow === "ellipsis",
        clipped: element.scrollWidth > element.clientWidth,
        insideViewport: element.getBoundingClientRect().right <= window.innerWidth,
      };
    });

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await openShareMenu(page);
    const description = page.locator("[data-share-public-form-link] [data-share-menu-description]");
    await expect(description).toHaveText(url);
    expect(await fitsOnOneLine(description)).toEqual({ oneLine: true, clipped: true, insideViewport: true });
    const menu = page.getByRole("menu");
    const menuBox = await menu.boundingBox();
    expect(menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= width).toBe(true);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    dialog = await openPublicForm(page);
    await dialog.locator("#public-form-link").hover();
    await expect(page.getByRole("tooltip").first()).toHaveText(url);
    await page.mouse.move(0, 0);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    expect(await fitsOnOneLine(dialog.locator("#public-form-link span"))).toEqual({
      oneLine: true,
      clipped: true,
      insideViewport: true,
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }

  expect(errors).toEqual([]);
});

// The page loads itself from scratch when its refresh does not arrive or comes from another version of the app.
const refreshesThatLoadThePageAgain = [
  { refresh: "does not arrive", answer: (route: Route) => route.abort("connectionreset") },
  {
    refresh: "comes from a newer version of the app",
    answer: async (route: Route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), "x-nextjs-deployment-id": "newer" } });
    },
  },
];

test("keeps what a visitor typed into the form when they come back from another tab", async ({
  page,
  companyId,
  browser,
}, testInfo) => {
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "organization")}`));
  const dialog = await openPublicForm(page);
  await dialog.locator("#public-form-save").click();
  const link = dialog.locator("#public-form-link");
  await expect(link).toHaveAttribute("data-value", /\/f\/[0-9a-f]{64}$/u);
  const { pathname } = new URL((await link.getAttribute("data-value")) ?? "");

  // As long as nothing is typed, the page refreshes itself when the visitor comes back. Leaving before that answer has
  // arrived in full would make the app load the page again, in the middle of the next step.
  const visitor = await anonymous(browser, testInfo);
  const input = visitor.page.locator("#public-form [data-field-id] input").first();
  await visitor.page.goto(pathname);
  await expectHydrated(input);
  const refreshed = requestEnd(visitor.page, (request) => isRefreshOf(visitor.page, request));
  await switchTabAndReturn(visitor.page);
  await refreshed;

  let pageLoads = 0;
  visitor.page.on("request", (request) => {
    if (request.isNavigationRequest()) pageLoads += 1;
  });
  for (const { refresh, answer } of refreshesThatLoadThePageAgain)
    await test.step(`the refresh ${refresh}`, async () => {
      await visitor.page.goto(pathname);
      await expectHydrated(input);
      await visitor.page.route("**/f/**", (route) =>
        isRefreshOf(visitor.page, route.request()) ? answer(route) : route.fallback(),
      );
      pageLoads = 0;
      await input.fill("Acme");
      await switchTabAndReturn(visitor.page);
      // Once something is typed the page asks for no refresh, so there is none to wait for. A sent form takes its turn
      // behind a refresh that is under way, and it needs the name: when it went through, the typed name was still there.
      await input.press("Enter");
      await expect
        .soft(visitor.page.locator("#public-form [data-public-form-phase]"))
        .toHaveAttribute("data-public-form-phase", "sent");
      expect.soft(pageLoads).toBe(0);
      await visitor.page.unroute("**/f/**");
    });

  await visitor.close();
  expect(visitor.errors).toEqual([]);
  expect(errors).toEqual([]);
});

test("shows a form in its own language to its owner, whose app speaks another one", async ({ page, companyId }) => {
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "organization")}`));
  const dialog = await openPublicForm(page);
  await openSetting(dialog, "page");
  await dialog.locator("#public-form-language").click();
  await page.getByRole("option", { name: englishMessages.Common.locales.de, exact: true }).click();
  await dialog.locator("#public-form-save").click();
  const link = dialog.locator("#public-form-link");
  await expect(link).toHaveAttribute("data-value", /\/de\/f\/[0-9a-f]{64}$/u);
  const { pathname } = new URL((await link.getAttribute("data-value")) ?? "");

  let pageLoads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest()) pageLoads += 1;
  });
  await page.goto(pathname);
  const input = page.locator("#public-form [data-field-id] input").first();
  await expectHydrated(input);
  await input.fill("Acme");
  await input.press("Enter");
  await expect(page.locator("#public-form [data-public-form-phase]")).toHaveAttribute("data-public-form-phase", "sent");
  await expect(page).toHaveURL(new RegExp(`${pathname}$`, "u"));
  expect(pageLoads).toBe(1);

  expect(errors).toEqual([]);
});
