import type { Page } from "@playwright/test";
import type { Client } from "pg";

import { randomUUID } from "node:crypto";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import type { RecordRef } from "../../features/records/record-model.schema";
import { setupIdempotencyKey } from "../../features/workspace-setup/setup-references";
import { postOk } from "./api";
import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test as base } from "./fixtures";
import { recordItem } from "./record-rows";
import { createBrowserWorkspace, insertStarterModel, removeBrowserWorkspace } from "./workspace";

declare global {
  interface Window {
    noticePositions: number[];
  }
}

const messages = englishMessages.ExampleRecords;
const UNCHANGED = ["Example audit", "Example workshop"];
const CHANGED = "Example retainer";

const test = base.extend({
  workspace: async ({ database }, use) => {
    const workspace = await createBrowserWorkspace(database, "Browser workspace", false);
    try {
      await insertStarterModel(database, workspace.companyId, workspace.userId);
      await use(workspace);
    } finally {
      await removeBrowserWorkspace(database, workspace);
    }
  },
});

async function mutate(page: Page, mutation: unknown, idempotencyKey: string = randomUUID()): Promise<RecordRef> {
  const { revision } = await postOk(page, "/api/v1/model/read", {});
  const written = await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: revision,
    idempotencyKey,
    mutation,
  });
  return written.refs[0];
}

async function addExamples(page: Page, database: Client, { companyId, userId }: { companyId: string; userId: string }) {
  const setupId = randomUUID();
  const typeId = presetId(companyId, "service");
  const name = (value: string) => ({ fieldId: presetId(companyId, "service.name"), value: { kind: "text", value } });
  const price = {
    fieldId: presetId(companyId, "service.amount"),
    value: { kind: "decimal", value: "100", currency: "EUR" },
  };
  const examples: RecordRef[] = [];
  for (const example of [...UNCHANGED, "Example support"])
    examples.push(
      await mutate(
        page,
        { action: "create", typeId, fields: [name(example), price] },
        setupIdempotencyKey(setupId, `sample:service:${examples.length + 1}`),
      ),
    );
  await mutate(page, {
    action: "update",
    ref: examples.at(-1),
    expectedVersion: 1,
    fields: [name(CHANGED)],
  });
  await database.query(
    'INSERT INTO "WorkspaceSetup" (id,"companyId","userId",status,created,"updatedAt") VALUES ($1,$2,$3,\'completed\',$4,NOW())',
    [setupId, companyId, userId, JSON.stringify({ sampleRecords: examples })],
  );
  return typeId;
}

/** Notes every place the notice has while a page loads: a button that moves is missed by the click. */
async function recordNoticePositions(page: Page) {
  await page.addInitScript(() => {
    const positions: number[] = [];
    window.noticePositions = positions;
    const look = () => {
      const notice = document.querySelector<HTMLElement>("[data-example-records]");
      if (notice?.offsetParent && positions.at(-1) !== notice.offsetTop) positions.push(notice.offsetTop);
      requestAnimationFrame(look);
    };
    look();
  });
}

async function addOwnService(page: Page, name: string) {
  const dialog = page.getByRole("dialog");
  await page.locator("#records-add").click();
  await dialog.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await dialog.getByRole("textbox", { name: "Price", exact: false }).fill("10");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(recordItem(page, name)).toBeVisible();
}

test("removes the unchanged examples of the setup once an own record exists", async ({
  page,
  database,
  workspace,
}, testInfo) => {
  const errors = collectPageErrors(page);
  const { companyId } = workspace;
  const typeId = await addExamples(page, database, workspace);
  const notice = page.locator("[data-example-records]");
  const remove = notice.getByRole("button", { name: messages.remove, exact: true });
  const confirmation = page.getByRole("alertdialog");
  const removed = page.locator("[data-sonner-toast]").filter({ hasText: "2 examples removed" });

  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await expect(recordItem(page, CHANGED)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(notice).toHaveCount(0);

  await addOwnService(page, "Own service");
  await expect(notice).toContainText("2 example records from the setup are still here.");
  await expect(notice).toHaveRole("status");

  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(remove).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: testInfo.outputPath(`examples-phone-${scheme}.png`), animations: "disabled" });
  }
  await page.emulateMedia({ colorScheme: "light" });
  if (viewport) await page.setViewportSize(viewport);
  await page.screenshot({ path: testInfo.outputPath("examples-list.png"), animations: "disabled" });

  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(confirmation).toContainText(messages.confirmTitle);
  await expect(confirmation).toContainText(
    "2 example records go to the trash. You can restore them there for 30 days. Your own records stay, and so do examples you have changed.",
  );
  await page.screenshot({ path: testInfo.outputPath("examples-question.png"), animations: "disabled" });
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
  await expect(confirmation).not.toBeVisible();
  await expect(remove).toBeFocused();

  await page.keyboard.press("Enter");
  await confirmation.getByRole("button", { name: messages.remove, exact: true }).press("Enter");
  await expect(removed).toBeVisible();
  await expect(confirmation).not.toBeVisible();
  await expect(notice).toHaveCount(0);
  for (const name of UNCHANGED) await expect(recordItem(page, name)).toHaveCount(0);
  await expect(recordItem(page, CHANGED)).toBeVisible();
  await expect(recordItem(page, "Own service")).toBeVisible();
  await expect(page.locator("#scroll-container").locator(":focus")).toHaveCount(1);

  await removed.getByRole("button", { name: "Undo", exact: true }).click();
  for (const name of UNCHANGED) await expect(recordItem(page, name)).toBeVisible();
  await expect(notice).toContainText("2 example records");

  await recordNoticePositions(page);
  await page.goto(companyPath(companyId, "/dashboard"));
  await expect(notice).toContainText("2 example records from the setup are still here.");
  await expect(page.locator("#global-data-views-all")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => window.noticePositions), "the notice stays where it first stood").toHaveLength(1);
  await page.screenshot({ path: testInfo.outputPath("examples-dashboard.png"), animations: "disabled" });
  await remove.click();
  await confirmation.getByRole("button", { name: messages.remove, exact: true }).click();
  await expect(removed).toBeVisible();
  await expect(notice).toHaveCount(0);

  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await expect(recordItem(page, "Own service")).toBeVisible();
  await expect(recordItem(page, CHANGED)).toBeVisible();
  for (const name of UNCHANGED) await expect(recordItem(page, name)).toHaveCount(0);
  expect(errors).toEqual([]);
});
