import type { Locator, Request } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/core";

import { z } from "zod";

import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { appPath } from "./app-paths";
import { mintApiKey } from "./api-key";
import { localE2eEnvironment } from "./local-environment";
import { test, expect, desktopOnly } from "./fixtures";
import { holdServerActions, serverActionIds } from "./server-actions";

const Page = z.object({ id: z.uuid(), markdown: z.string() });

test.use({ viewport: { width: 1600, height: 1000 } });

// Wait for native selection changes to reach the editor before sending another key.
async function caretToEnd(block: Locator) {
  await expect(async () => {
    await block.click();
    await block.page().keyboard.press("End");
    expect(
      await block.evaluate((element) => {
        const selection = getSelection();
        if (!selection?.isCollapsed || !selection.anchorNode || !element.contains(selection.anchorNode)) return false;
        const editor = element.closest<TiptapEditorHTMLElement>(".tiptap")?.editor;
        if (
          !editor?.state.selection.empty ||
          editor.state.selection.from !== editor.view.posAtDOM(selection.anchorNode, selection.anchorOffset)
        )
          return false;
        const remaining = document.createRange();
        remaining.selectNodeContents(element);
        remaining.setStart(selection.anchorNode, selection.anchorOffset);
        return remaining.toString() === "";
      }),
    ).toBe(true);
  }).toPass({ timeout: 15000 });
}

test("edits fenced code blocks in a Knowledge Base page and keeps them as fenced Markdown", async ({
  page,
  playwright,
  database,
  workspace,
}) => {
  const { baseUrl } = localE2eEnvironment();
  const { key } = await mintApiKey(database, workspace, "Wiki code block verification");
  const api = await playwright.request.newContext({ baseURL: baseUrl, extraHTTPHeaders: { "x-api-key": key } });
  try {
    const created = await api.post("/api/v1/wiki/create", {
      data: {
        pages: [
          {
            title: "Local setup",
            markdown:
              "# Setup\n\nInstall first.\n\n```bash\nyarn install\n```\n\n## Run\n\nStart the server.\n\n## Deploy\n\nShip it.",
          },
        ],
      },
    });
    expect(created.ok()).toBe(true);
    const [wikiPage] = z.array(Page.pick({ id: true })).parse(await created.json());

    await page.goto(appPath(workspace.slug, `/wiki?page=${wikiPage.id}`));
    const document = page.locator(".tiptap");
    const fencedBlock = document.locator("pre code").first();
    await expect(fencedBlock).toHaveText("yarn install");
    await expect(document.locator("pre").first()).toHaveCSS("overflow-x", "auto");
    const bar = page.locator('[data-slot="unsaved-changes-bar"]');
    await expect(bar).toHaveCount(0);
    const title = page.getByRole("textbox", { name: englishMessages.Wiki.pageTitle, exact: true });
    await title.fill("Discarded title");
    await expect(bar).toBeVisible();
    await bar.getByRole("button", { name: englishMessages.Common.actions.cancel, exact: true }).click();
    await expect(title).toHaveValue("Local setup");
    await expect(bar).toHaveCount(0);
    await expect(fencedBlock).toHaveText("yarn install");

    await caretToEnd(fencedBlock);
    await page.keyboard.press("Enter");
    await page.keyboard.type("yarn dev");

    await caretToEnd(document.getByText("Start the server."));
    await page.keyboard.press("Enter");
    await page.keyboard.type("```js ");
    await page.keyboard.type("console.log(1)");
    await expect(document.locator("pre code")).toHaveText(["yarn install\nyarn dev", "console.log(1)"]);

    // Saving refreshes the route; Firefox aborts that refresh on reload and Next then navigates again, aborting the reload.
    const refreshes: Request[] = [];
    const pending = new Set<Request>();
    page.on("request", (request) => {
      const headers = request.headers();
      if (headers["rsc"] !== "1" || headers["next-router-prefetch"] || new URL(request.url()).pathname !== appPath(workspace.slug, "/wiki"))
        return;
      refreshes.push(request);
      pending.add(request);
    });
    page.on("requestfinished", (request) => pending.delete(request));
    page.on("requestfailed", (request) => pending.delete(request));
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: englishMessages.Common.actions.cancel, exact: true })).toBeInViewport({ ratio: 1 });
    await expect(bar.getByRole("button", { name: englishMessages.Common.actions.save, exact: true })).toBeInViewport({ ratio: 1 });
    await bar.getByRole("button", { name: englishMessages.Common.actions.save, exact: true }).click();
    await expect
      .poll(async () => {
        const read = await api.post("/api/v1/wiki/read", { data: { id: wikiPage.id } });
        return Page.parse(await read.json()).markdown;
      })
      .toBe(
        "# Setup\n\nInstall first.\n\n```bash\nyarn install\nyarn dev\n```\n\n## Run\n\nStart the server.\n\n```js\nconsole.log(1)\n```\n\n## Deploy\n\nShip it.",
      );

    await expect(bar).toHaveCount(0);
    await expect.poll(() => refreshes.length > 0 && pending.size === 0).toBe(true);
    await page.reload();
    await expect(page.locator(".tiptap pre code")).toHaveText(["yarn install\nyarn dev", "console.log(1)"]);
  } finally {
    await api.dispose();
  }
});

test("guards a draft in the page sheet and saves a new page through the shared bar", async ({
  page,
  playwright,
  database,
  workspace,
  isMobile,
}, testInfo) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1280, height: isMobile ? 780 : 800 });
  const { baseUrl } = localE2eEnvironment();
  const { key } = await mintApiKey(database, workspace, "Wiki draft action verification");
  const api = await playwright.request.newContext({ baseURL: baseUrl, extraHTTPHeaders: { "x-api-key": key } });
  try {
    const markdown = Array.from({ length: 60 }, (_, index) => `Saved paragraph ${index + 1}.`).join("\n\n");
    const created = await api.post("/api/v1/wiki/create", {
      data: { pages: [{ title: "Saved reference", markdown }] },
    });
    expect(created.ok()).toBe(true);
    const [wikiPage] = z.array(Page.pick({ id: true })).parse(await created.json());
    await page.goto(appPath(workspace.slug, `/wiki?page=${wikiPage.id}`));
    const title = page.getByRole("textbox", { name: englishMessages.Wiki.pageTitle, exact: true });
    const newPage = page.locator("header").getByRole("button", { name: englishMessages.Wiki.newPage, exact: true });
    const sheet = page.getByRole("dialog");
    const moreActions = sheet.getByRole("button", { name: englishMessages.Common.actions.moreActions, exact: true });
    const deletePage = page.getByRole("menuitem", { name: englishMessages.Wiki.delete, exact: true });
    const expectDeleteOffered = async (offered: boolean) => {
      await moreActions.click();
      await expect(deletePage).toHaveCount(offered ? 1 : 0);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
    };
    const bar = page.locator('[data-slot="unsaved-changes-bar"]');
    const confirmation = page.getByRole("alertdialog");
    await expect(page.locator('.tiptap[contenteditable="true"]')).toBeVisible();
    await expect(title).toHaveValue("Saved reference");
    await expect(bar).toHaveCount(0);
    await expectDeleteOffered(true);
    await title.fill("Unsaved reference");
    await expect(title).toHaveValue("Unsaved reference");
    await expect(bar).toBeVisible();
    await expectDeleteOffered(true);
    const scrolled = await sheet.locator("[data-wiki-page-scroller]").evaluate((body) => {
      body.scrollTop = body.scrollHeight;
      return body.scrollTop;
    });
    expect(scrolled).toBeGreaterThan(0);
    await expect(bar.getByRole("button", { name: englishMessages.Common.actions.save, exact: true })).toBeInViewport({ ratio: 1 });
    await expect(bar.getByRole("button", { name: englishMessages.Common.actions.cancel, exact: true })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath("wiki-draft-actions.png"), animations: "disabled" });

    // Closing the sheet with an unsaved draft asks first; keeping the draft leaves the page open.
    await page.keyboard.press("Escape");
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole("button", { name: englishMessages.Common.actions.cancel, exact: true }).click();
    await expect(confirmation).not.toBeVisible();
    await expect(title).toHaveValue("Unsaved reference");

    // Discarding closes the sheet and returns to the map or list; the page itself is unchanged.
    await page.keyboard.press("Escape");
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(confirmation).not.toBeVisible();
    await expect(sheet).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]page=/);

    await newPage.click();
    await expect(title).toHaveValue("");
    await expectDeleteOffered(false);
    await expect(bar).toBeVisible();
    await expect(bar).not.toContainText(englishMessages.Common.unsavedChanges);
    await bar.getByRole("button", { name: englishMessages.Common.actions.save, exact: true }).click();
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await expect(title).toBeFocused();

    await title.fill("Created with the shared bar");
    await page.locator('.tiptap[contenteditable="true"]').fill("The saved draft is independent of the original page.");
    await bar.getByRole("button", { name: englishMessages.Common.actions.save, exact: true }).click();
    await expect(bar).toHaveCount(0);
    await expect(page).toHaveURL(/[?&]page=/);
    await expectDeleteOffered(true);
    await expect.poll(async () => (await database.query(
      'SELECT title,markdown FROM "WikiPage" WHERE "companyId"=$1 AND title=$2',
      [workspace.companyId, "Created with the shared bar"],
    )).rows).toEqual([{ title: "Created with the shared bar", markdown: "The saved draft is independent of the original page." }]);
    const original = await api.post("/api/v1/wiki/read", { data: { id: wikiPage.id } });
    expect(Page.parse(await original.json()).markdown).toBe(markdown);
  } finally {
    await api.dispose();
  }
});

test("Tab passes through a page without changing it, and indents a list once somebody writes in it", async ({
  page,
  playwright,
  database,
  workspace,
}) => {
  desktopOnly("A phone has no tab key");
  const { baseUrl } = localE2eEnvironment();
  const { key } = await mintApiKey(database, workspace, "Wiki keyboard verification");
  const api = await playwright.request.newContext({ baseURL: baseUrl, extraHTTPHeaders: { "x-api-key": key } });
  try {
    const created = await api.post("/api/v1/wiki/create", {
      data: { pages: [{ title: "Shopping", markdown: "- Bread\n- Milk\n\nThank you." }] },
    });
    expect(created.ok()).toBe(true);
    const [wikiPage] = z.array(Page.pick({ id: true })).parse(await created.json());
    await page.goto(appPath(workspace.slug, `/wiki?page=${wikiPage.id}`));
    const text = page.locator(".tiptap");
    const bar = page.locator('[data-slot="unsaved-changes-bar"]');
    const title = page.getByRole("textbox", { name: englishMessages.Wiki.pageTitle, exact: true });
    await expect(text).toContainText("Milk");
    const goThrough = async (tab: "Shift+Tab" | "Tab") => {
      for (let stop = 0; stop < 20; stop++) {
        await page.keyboard.press(tab);
        if (await text.evaluate((element) => element === document.activeElement)) break;
      }
      await expect(text).toBeFocused();
      await page.keyboard.press(tab);
      await expect(text).not.toBeFocused();
    };
    await title.focus();
    await goThrough("Tab");
    await goThrough("Shift+Tab");
    await expect(bar).toHaveCount(0);

    await caretToEnd(text.getByText("Milk"));
    await page.keyboard.press("Escape");
    await expect(title).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(text).not.toBeFocused();
    await expect(bar).toHaveCount(0);

    await caretToEnd(text.getByText("Milk"));
    await page.keyboard.press("Tab");
    await expect(text.locator("li li")).toHaveText("Milk");
    await expect(bar).toBeVisible();
  } finally {
    await api.dispose();
  }
});

test("takes text at the cursor while a page is being saved and after it", async ({ page, database, workspace }) => {
  desktopOnly("A touch device locks the text while a page is being saved, so that its keyboard closes.");
  const actions = "app/[locale]/(protected)/w/[workspace]/wiki/actions.ts";
  const saves = new Set([
    ...serverActionIds(actions, "createWikiPagesAction"),
    ...serverActionIds(actions, "updateWikiPageAction"),
  ]);
  const stored = async () => {
    const pages = await database.query<{ markdown: string }>(
      'SELECT markdown FROM "WikiPage" WHERE "companyId"=$1 AND title=$2',
      [workspace.companyId, "Opening hours"],
    );
    return pages.rows.map(({ markdown }) => markdown);
  };
  await page.goto(appPath(workspace.slug, "/wiki"));
  await page.locator("header").getByRole("button", { name: englishMessages.Wiki.newPage, exact: true }).click();
  const title = page.getByRole("textbox", { name: englishMessages.Wiki.pageTitle, exact: true });
  const bar = page.locator('[data-slot="unsaved-changes-bar"]');
  const text = page.locator(".tiptap");
  const firstLine = text.locator("p").first();
  await title.fill("Opening hours");
  await text.click();
  await page.keyboard.type("Open daily");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- Monday");
  await caretToEnd(firstLine);

  const release = await holdServerActions(page, saves);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(title).not.toBeEditable();
  await page.keyboard.type(" from nine");
  await expect(firstLine).toHaveText("Open daily from nine");
  release();
  await expect(page).toHaveURL(/[?&]page=/);
  await expect(title).toBeEditable();
  expect(await stored()).toEqual(["Open daily\n\n- Monday"]);
  await page.keyboard.type(" to five");
  await expect(firstLine).toHaveText("Open daily from nine to five");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(bar).toHaveCount(0);
  expect(await stored()).toEqual(["Open daily from nine to five\n\n- Monday"]);
  await page.keyboard.type(" in winter");
  await expect(firstLine).toHaveText("Open daily from nine to five in winter");
  await expect(text.locator("li")).toHaveText("Monday");
});
