import type { Locator } from "@playwright/test";

import { appPath, appUrlPattern } from "./app-paths";
import { expectBlockedEmailScripts } from "./browser-diagnostics";
import { DEMO_COMPANY_ID, DEMO_SLUG, DEMO_CONTENT, expect, paintedFrames, test } from "./demo-seed";
import { recordRows } from "./record-rows";
import { e2eAppMode } from "./workspace-switching";

/**
 * The seeded workspace beyond records: webhooks and deliveries, the inbox, the Knowledge Base and routines. Webhooks
 * and routines mirror `prisma/seeds/webhooks.ts` and `routines.ts`, which load the Prisma client and stay out of here.
 */
const HEALTHY_URL = "https://accounting-bridge.harborlane-it.example/hooks/crm";
const HEALTHY_DESCRIPTION = "Send deal and organization changes to the accounting bridge";
const PAUSED_URL = "https://dispatch.harborlane-it.example/hooks/tasks";
const PAUSED_DESCRIPTION = "Task changes for the dispatch board (paused while the receiver is down)";
const ROUTINES = [
  "Draft replies to new emails",
  "Every morning, draft follow-ups for deals due today",
  "Follow up on stale deals",
  "Friday wrap-up notes on open deals",
  "Morning pipeline briefing",
];
const THREADS = DEMO_CONTENT.messaging?.threads ?? [];

test("webhooks show the healthy accounting bridge with successful deliveries and the paused dispatch hook with failures", async ({
  page,
  database,
  errors,
}) => {
  const { rows: hooks } = await database.query<{ url: string; description: string; enabled: boolean }>(
    `SELECT url, description, enabled FROM "Webhook" WHERE "companyId"=$1 ORDER BY url`,
    [DEMO_COMPANY_ID],
  );
  expect(hooks.map(({ url, enabled }) => [url, enabled])).toEqual([
    [HEALTHY_URL, true],
    [PAUSED_URL, false],
  ]);
  const { rows: deliveries } = await database.query<{ url: string; status: string; count: number }>(
    `SELECT url, status::text, count(*)::int AS count FROM "WebhookDelivery" WHERE "companyId"=$1
     GROUP BY url, status ORDER BY url, status`,
    [DEMO_COMPANY_ID],
  );
  expect(deliveries).toEqual([
    { url: HEALTHY_URL, status: "success", count: 18 },
    { url: PAUSED_URL, status: "failed", count: 8 },
  ]);

  await page.goto(appPath(DEMO_SLUG, "/settings/webhooks"));
  const healthy = recordRows(page).filter({ hasText: HEALTHY_URL });
  const paused = recordRows(page).filter({ hasText: PAUSED_URL });
  await expect(healthy).toContainText(HEALTHY_DESCRIPTION);
  await expect(healthy).toContainText("Active");
  // The pause reason is part of the description: the receiver is down, so the hook is switched off.
  await expect(paused).toContainText(PAUSED_DESCRIPTION);
  await expect(paused).toContainText(/Switched off|Paused/);

  await page.goto(appPath(DEMO_SLUG, "/settings/webhook-deliveries"));
  const rows = recordRows(page);
  await expect(rows.filter({ hasText: HEALTHY_URL }).first()).toBeVisible();
  await expect(rows.filter({ hasText: PAUSED_URL }).first()).toBeVisible();
  for (const row of await rows.filter({ hasText: HEALTHY_URL }).all()) {
    await expect(row).toContainText("Delivered");
    await expect(row.getByText(/^200$/)).toHaveCount(1);
  }
  for (const row of await rows.filter({ hasText: PAUSED_URL }).all()) {
    await expect(row).toContainText("Failed");
    await expect(row.getByText(/^(404|500|502|503|504)$/)).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

test("inbox threads are listed and linked to the records they were explicitly linked to", async ({
  page,
  database,
  errors,
}) => {
  test.skip(e2eAppMode() === "self-hosted", "The Inbox is available on Customermates Cloud only");
  expectBlockedEmailScripts(page);
  const { rows: threads } = await database.query<{ id: string; title: string | null }>(
    `SELECT id, coalesce(nullif(subject, ''), name) AS title FROM "MessagingThread" WHERE "companyId"=$1
     ORDER BY "lastMessageAt" DESC NULLS LAST`,
    [DEMO_COMPANY_ID],
  );
  expect(threads.length).toBe(THREADS.length);
  const titles = THREADS.flatMap((thread) => thread.subject ?? thread.name ?? []);
  expect(threads.flatMap(({ title }) => title ?? []).sort()).toEqual([...titles].sort());
  await page.goto(appPath(DEMO_SLUG, "/inbox"));
  for (const title of titles) await expect(page.getByText(title, { exact: true }).first()).toBeVisible();

  const { rows: links } = await database.query<{ threadId: string; list: string; record: string }>(
    `SELECT l."threadId", t.label AS list, v."textValue" AS record FROM "MessagingThreadRecordLink" l
     JOIN "RecordTypeDefinition" t ON t."companyId"=l."companyId" AND t.id=l."typeId"
     JOIN "RecordValue" v ON v."companyId"=l."companyId" AND v."typeId"=l."typeId" AND v."recordId"=l."recordId"
       AND v."fieldId"=t.definition->>'primaryFieldId'
     WHERE l."companyId"=$1 ORDER BY l."threadId", t.label`,
    [DEMO_COMPANY_ID],
  );
  const seeded = THREADS.flatMap((thread) => thread.links ?? []);
  expect(links.length).toBe(seeded.length);
  const label = (key: string) => DEMO_CONTENT.lists.find((list) => list.key === key)?.label;
  expect([...new Set(links.map(({ list }) => list))].sort()).toEqual(
    [...new Set(seeded.map((link) => label(link.split(":")[0])))].sort(),
  );
  // A thread without links stays unlinked: links come only from the seed's explicit list, never from participants.
  expect(new Set(links.map(({ threadId }) => threadId)).size).toBe(THREADS.filter(({ links }) => links?.length).length);
  for (const threadId of [...new Set(links.map((link) => link.threadId))]) {
    await page.goto(appPath(DEMO_SLUG, `/inbox?threadId=${threadId}`));
    const settings = page
      .getByRole("button", { name: "Conversation settings", exact: true })
      .and(page.locator('[data-slot="badge"]'));
    await expect(settings).toBeVisible();
    const dialog = page.getByRole("dialog", { name: "Conversation settings", exact: true });
    await expect(async () => {
      if (!(await dialog.isVisible())) await settings.click();
      await expect(dialog).toBeVisible({ timeout: 1000 });
    }).toPass();
    const conversation = dialog.getByRole("region", { name: "Conversation records", exact: true });
    for (const link of links.filter((candidate) => candidate.threadId === threadId)) {
      await expect(conversation.getByRole("button", { name: `Open record: ${link.record}`, exact: true })).toBeVisible();
      await expect(dialog).toContainText(link.record);
    }
    await page.keyboard.press("Escape");
  }
  // Email bodies render in a sandboxed frame without scripts; Chromium reports that block, which is expected.
  expect(errors).toEqual([]);
});

async function emailBodyColors(frame: Locator) {
  return frame
    .contentFrame()
    .locator("body")
    .evaluate((body) => {
      const luminance = (color: string) => {
        const [red = 0, green = 0, blue = 0] = (color.match(/[\d.]+/g) ?? []).map(Number);
        return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
      };
      const style = getComputedStyle(body);
      const painted = [
        style.backgroundColor,
        getComputedStyle(body.ownerDocument.documentElement).backgroundColor,
      ].find((color) => !/^rgba\(.*,\s*0\)$|^transparent$/.test(color));
      return { background: luminance(painted ?? ""), text: luminance(style.color) };
    });
}

test("email bodies follow the app theme, adaptive emails switch, and other external HTML stays on paper", async ({
  page,
  database,
  errors,
}, testInfo) => {
  test.skip(
    e2eAppMode() === "self-hosted",
    "The Inbox, where email bodies render, is available on Customermates Cloud only",
  );
  expectBlockedEmailScripts(page);
  const adaptiveSubject = "Support renewal and the new treatment room";
  const paperSubject = "Introduction – IT support for the hotel";
  const { rows: threads } = await database.query<{ id: string; subject: string }>(
    `SELECT id, subject FROM "MessagingThread" WHERE "companyId"=$1 AND subject = ANY($2)`,
    [DEMO_COMPANY_ID, [adaptiveSubject, paperSubject]],
  );
  const threadId = (subject: string) => threads.find((thread) => thread.subject === subject)?.id;
  expect(threads).toHaveLength(2);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(appPath(DEMO_SLUG, `/inbox?threadId=${threadId(adaptiveSubject)}`));
    const own = page.locator('iframe[data-email-tone="own"]').first();
    const adaptive = page.locator('iframe[data-email-tone="adaptive"]').first();
    await expect(own).toBeVisible();
    await expect(adaptive).toBeVisible();
    await expect(adaptive.contentFrame().getByText("Workstation inventory")).toBeVisible();
    await expect(own).toHaveCSS("color-scheme", scheme);
    await expect.poll(async () => (await emailBodyColors(own)).background > 0.5).toBe(scheme === "light");
    const ownColors = await emailBodyColors(own);
    const adaptiveColors = await emailBodyColors(adaptive);
    if (scheme === "dark") {
      expect(ownColors.background).toBeLessThan(0.2);
      expect(ownColors.text).toBeGreaterThan(0.8);
      expect(adaptiveColors.background).toBeLessThan(0.2);
      expect(adaptiveColors.text).toBeGreaterThan(0.8);
    } else {
      expect(ownColors.background).toBeGreaterThan(0.9);
      expect(adaptiveColors.background).toBeGreaterThan(0.9);
    }
    const ownHeight = await own.evaluate((frame) => frame.getBoundingClientRect().height);
    const ownContent = await own
      .contentFrame()
      .locator("body")
      .evaluate((body) => body.scrollHeight);
    expect(ownHeight).toBeGreaterThanOrEqual(ownContent);
    await adaptive.scrollIntoViewIfNeeded();
    await paintedFrames(page);
    await page.screenshot({ path: testInfo.outputPath(`email-thread-${scheme}.png`), animations: "disabled" });

    await page.goto(appPath(DEMO_SLUG, `/inbox?threadId=${threadId(paperSubject)}`));
    const paper = page.locator('iframe[data-email-tone="paper"]').first();
    await expect(paper.contentFrame().getByText("Open around the clock")).toBeVisible();
    await expect(paper).toHaveCSS("color-scheme", "light");
    expect((await emailBodyColors(paper)).background).toBeGreaterThan(0.9);
    await paper.scrollIntoViewIfNeeded();
    await paintedFrames(page);
    await page.screenshot({ path: testInfo.outputPath(`email-paper-${scheme}.png`), animations: "disabled" });
  }
  await page.emulateMedia({ colorScheme: "light" });
  expect(errors).toEqual([]);
});

test("the Knowledge Base lists the Operating Guide and the procedures, and a procedure opens", async ({
  page,
  database,
  errors,
}, testInfo) => {
  const { rows: pages } = await database.query<{ id: string; title: string; kind: string }>(
    `SELECT id, title, kind::text FROM "WikiPage" WHERE "companyId"=$1 ORDER BY "sortOrder"`,
    [DEMO_COMPANY_ID],
  );
  expect(pages.map(({ title, kind }) => ({ title, kind }))).toEqual(
    DEMO_CONTENT.wiki.map(({ title, kind }) => ({ title, kind })),
  );
  const seeded = DEMO_CONTENT.wiki.find(({ kind }) => kind === "procedure");
  const procedure = pages.find(({ title }) => title === seeded?.title);
  if (!seeded || !procedure) throw new Error("The seeded Knowledge Base has no procedure");
  const heading = seeded.markdown.find((line) => line.startsWith("## "))?.slice(3);
  await page.goto(appPath(DEMO_SLUG, "/wiki"));
  if (testInfo.project.use.isMobile) {
    // A phone has no room for the map: the pages are a list by kind, and a row opens the same sheet.
    const list = page.getByRole("navigation", { name: "Knowledge Base pages" });
    await expect(list).toBeVisible();
    await expect(page.getByRole("application", { name: /Knowledge Base pages/ })).toHaveCount(0);
    for (const { title } of pages) await expect(list.getByRole("link", { name: title, exact: true })).toBeVisible();
    await list.getByRole("link", { name: procedure.title, exact: true }).click();
  } else {
    const map = page.getByRole("application", { name: /Knowledge Base pages/ });
    await expect(map).toBeVisible();
    await expect.poll(() => map.locator("> g").getAttribute("transform")).not.toBe("translate(0 0) scale(1)");
    const node = (title: string) =>
      map.getByRole("button", { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(`) });
    for (const { title } of pages) await expect(node(title)).toBeVisible();
    // The seeded pages link to each other, so every page hangs on the map by at least one line.
    expect(await map.locator("line").count()).toBeGreaterThanOrEqual(pages.length - 1);
    await node(procedure.title).click();
  }
  const sheet = page.getByRole("dialog", { name: procedure.title, exact: true });
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`[?&]page=${procedure.id}`));
  await expect(sheet.getByRole("textbox", { name: "Page title", exact: true })).toHaveValue(procedure.title);
  await expect(sheet.getByRole("heading", { name: heading })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^[1-9]\d* pages? links? here$/ })).toBeVisible();
  await expect(sheet.locator("[data-wiki-linked-pages]").getByRole("button").first()).toBeVisible();
  await sheet.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Page settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Page settings", exact: true });
  await expect(settings.getByRole("combobox", { name: "Page type" })).toHaveText("Procedure");
  await expect(settings.getByRole("textbox", { name: /When to use/ })).not.toHaveValue("");
  expect(errors).toEqual([]);
});

test("routines are listed with their owners and triggers", async ({ page, database, errors }) => {
  test.skip(e2eAppMode() === "self-hosted", "Routines are available on Customermates Cloud only");
  const { rows: routines } = await database.query<{
    name: string;
    trigger: string;
    cron: string | null;
    enabled: boolean;
  }>(
    `SELECT name, "triggerKind"::text AS trigger, "cronExpression" AS cron, enabled FROM "Routine"
     WHERE "companyId"=$1 AND "deletedAt" IS NULL ORDER BY name`,
    [DEMO_COMPANY_ID],
  );
  expect(routines.map(({ name }) => name)).toEqual(ROUTINES);
  expect(new Set(routines.map(({ trigger }) => trigger))).toEqual(new Set(["event", "schedule"]));
  await page.goto(appPath(DEMO_SLUG, "/routines"));
  for (const routine of routines) {
    const row = recordRows(page).filter({ has: page.getByText(routine.name, { exact: true }) });
    await expect(row, routine.name).toBeVisible();
    // The list shows how each automation starts: the event by name, or the schedule in words.
    const starts = row.locator("[data-automation-starts]");
    if (routine.trigger === "event") await expect(starts).toHaveAttribute("data-automation-starts", "event");
    else {
      await expect(starts).toHaveAttribute("data-automation-starts", "schedule");
      // Schedules read in words, for example "Weekdays at 08:00 AM" or "Every Monday at 07:00 AM", never as cron.
      await expect(row).toContainText(/(Every|Weekdays|Weekends|Daily)\b.* at \d{1,2}:\d{2}/);
      if (routine.cron) await expect(row).not.toContainText(routine.cron);
    }
    await expect(row).toContainText(routine.enabled ? "Active" : "Paused");
  }
  expect(errors).toEqual([]);
});

test("self-hosted keeps the seeded Inbox and routines out of reach and sends their pages to the dashboard", async ({
  page,
  errors,
}, testInfo) => {
  test.skip(e2eAppMode() !== "self-hosted", "The Inbox and routines are available on Customermates Cloud");
  await page.goto(appPath(DEMO_SLUG, "/inbox"));
  await expect(page).toHaveURL(appUrlPattern(DEMO_SLUG, "/dashboard$"));
  await page.goto(appPath(DEMO_SLUG, "/routines"));
  await expect(page).toHaveURL(appUrlPattern(DEMO_SLUG, "/automations\\?filters=automationKind%3Ain%3Aroutine$"));
  // The empty list proves that it has loaded; only then does the absence of the seeded routines say something.
  await expect(page.getByText("No matches", { exact: true })).toBeVisible();
  for (const name of ROUTINES) await expect(recordRows(page).filter({ hasText: name })).toHaveCount(0);
  // The phone sidebar is a closed sheet; the desktop sidebar shows the navigation without either entry.
  if (!testInfo.project.use.isMobile) {
    const navigation = page.locator('[data-sidebar="sidebar"]');
    await expect(navigation.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
    await expect(navigation.getByRole("link", { name: "Inbox", exact: true })).toHaveCount(0);
    await expect(navigation.locator('a[href*="routine"]')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
