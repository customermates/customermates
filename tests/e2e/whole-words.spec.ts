import type { Locator } from "@playwright/test";

import { randomUUID } from "node:crypto";

import germanMessages from "../../i18n/locales/de.json" with { type: "json" };
import englishMessages from "../../i18n/locales/en.json" with { type: "json" };
import { presetId } from "../../features/records/crm-preset";
import { postOk, readModel } from "./api";
import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";

const isWhole = (word: Locator) =>
  word.evaluate((element) =>
    [element, ...element.querySelectorAll("*")].every(
      (part) => getComputedStyle(part).overflowX === "visible" || part.scrollWidth <= part.clientWidth + 1,
    ),
  );

test("the name of a settings page stands whole in the top bar of a phone, in English and in German", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [locale, messages] of [
    ["en", englishMessages],
    ["de", germanMessages],
  ] as const) {
    await database.query('UPDATE "User" SET "displayLanguage"=$1 WHERE id=$2', [locale, workspace.userId]);
    for (const [path, name] of [
      ["/settings/incoming-webhooks", messages.SettingsNav.incomingWebhooks],
      ["/settings/members", messages.SettingsNav.members],
      ["/settings/webhook-deliveries", messages.SettingsNav.deliveries],
      ["/settings/activity", messages.SettingsNav.activity],
      ["/wiki", messages.NavigationBar.wiki],
    ]) {
      await page.goto(companyPath(companyId, path, locale));
      const heading = page.locator("h1");
      await expect(heading, path).toHaveText([name]);
      expect(await isWhole(heading), `${locale} ${path}`).toBe(true);
    }
  }
});

test("the way back in the top bar is a named arrow on a phone and a word from a tablet on", async ({
  page,
  companyId,
}) => {
  const errors = collectPageErrors(page);
  const { NavigationBar } = englishMessages;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(companyPath(companyId, "/settings/members"));
  const back = page.locator("header").getByRole("link", { name: NavigationBar.settings, exact: true });
  await expect(back.locator("svg")).toBeVisible();
  expect((await back.boundingBox())?.width).toBeLessThan(40);

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(back.locator("svg")).toBeHidden();
  expect(await isWhole(back)).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await back.click();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page.locator("h1")).toHaveText([englishMessages.SettingsNav.profile]);
  await expect(page.locator("h1")).toBeVisible();
  await expect(back).toBeHidden();
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(back).toBeVisible();
  expect(errors).toEqual([]);
});

test("tabs show their whole words on a phone, and the row scrolls to the chosen one", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await database.query('INSERT INTO "Notification" (id,"companyId","userId",kind,title) VALUES ($1,$2,$3,$4,$5)', [
    randomUUID(),
    companyId,
    workspace.userId,
    "replyReceived",
    "New reply",
  ]);
  await database.query('UPDATE "User" SET "displayLanguage"=$1 WHERE id=$2', ["de", workspace.userId]);
  await page.goto(companyPath(companyId, "/notifications", "de"));
  const row = page.getByRole("main").getByRole("tablist").first();
  const tabs = row.getByRole("tab");
  await expect(tabs.first()).toBeVisible();
  await expect(tabs.first()).toHaveText(germanMessages.Notifications.pageFilters.all);
  for (const word of await tabs.locator("> span:first-child").all())
    expect(await isWhole(word), (await word.textContent()) ?? "").toBe(true);

  await tabs.last().click();
  await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
  await expect
    .poll(async () => {
      const outer = await row.boundingBox();
      const inner = await tabs.last().boundingBox();
      return Boolean(outer && inner && inner.x >= outer.x && inner.x + inner.width <= outer.x + outer.width);
    })
    .toBe(true);
  expect(errors).toEqual([]);
});

test("a calendar without any date field says so and leads to the data model", async ({ page, companyId }) => {
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/calendar"));
  const main = page.getByRole("main");
  await expect(main).toContainText("None of your lists has a date field yet. Add one in the data model.");
  await main.getByRole("link", { name: "data model", exact: true }).click();
  await expect(page).toHaveURL(/\/configure$/);
  expect(errors).toEqual([]);
});

test("the week on a tablet keeps its days wide enough to read, scrolls sideways and opens at today", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 768, height: 1024 });
  const typeId = presetId(companyId, "organization");
  const dateFieldId = randomUUID();
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: (await readModel(database, companyId)).revision,
    idempotencyKey: randomUUID(),
    operations: [
      {
        operation: "putField",
        field: {
          id: dateFieldId,
          typeId,
          label: "Due on",
          valueType: "date",
          required: false,
          multiple: false,
          behavior: { kind: "input" },
          archived: false,
          options: [],
          position: 100,
        },
      },
    ],
  });
  await database.query(
    'INSERT INTO "P13n" (id,"companyId","userId","p13nId",settings,"updatedAt","columnOrder","hiddenColumns") VALUES ($5,$1,$2,$3,$4,NOW(),ARRAY[]::text[],ARRAY[]::text[])',
    [
      companyId,
      workspace.userId,
      "combined-calendar",
      JSON.stringify({
        mode: "week",
        timeZone: "UTC",
        calendarIds: [],
        sources: [
          {
            id: randomUUID(),
            typeId,
            calendar: { dateFieldId },
            filters: [],
            enabled: true,
            color: "default",
          },
        ],
      }),
      randomUUID(),
    ],
  );
  await page.goto(companyPath(companyId, "/calendar"));
  const schedule = page.locator("[data-planner-week-schedule]");
  await expect(schedule).toBeVisible();

  const today = new Date().toISOString().slice(0, 10);
  const day = schedule.locator(`[data-planner-schedule-day="${today}"]`);
  const head = page.locator(`[data-planner-all-day] [data-calendar-day="${today}"]`).first();
  await expect(day).toBeVisible();
  const boxes = async () => {
    const [outer, inner, above] = await Promise.all([schedule.boundingBox(), day.boundingBox(), head.boundingBox()]);
    if (!outer || !inner || !above) throw new Error("Expected the week to be drawn");
    return { outer, inner, above };
  };
  const opened = await boxes();
  expect(opened.inner.width).toBeGreaterThanOrEqual(90);
  expect(opened.inner.x).toBeGreaterThanOrEqual(opened.outer.x);
  expect(opened.inner.x + opened.inner.width).toBeLessThanOrEqual(opened.outer.x + opened.outer.width + 1);

  await schedule.evaluate((element) => element.scrollTo({ left: 0 }));
  await schedule.evaluate(async (element) => {
    for (let step = 0; step < 20; step += 1) {
      element.scrollLeft += 7;
      await new Promise(requestAnimationFrame);
    }
  });
  const reached = await schedule.evaluate((element) => [
    element.scrollLeft,
    Math.min(140, element.scrollWidth - element.clientWidth),
  ]);
  expect(reached[0]).toBeGreaterThanOrEqual(reached[1] - 1);

  for (const left of [0, 10_000]) {
    await schedule.evaluate((element, to) => element.scrollTo({ left: to }), left);
    await expect
      .poll(async () => {
        const { inner, above } = await boxes();
        return Math.abs(inner.x - above.x);
      })
      .toBeLessThanOrEqual(2);
  }
  expect(errors).toEqual([]);
});
