import { randomUUID } from "node:crypto";

import type { CDPSession, Locator, Page } from "@playwright/test";
import type { Client } from "pg";
import type { BrowserWorkspace } from "./workspace";

import { presetId } from "../../features/records/crm-preset";
import { postOk, readModel } from "./api";
import { pagePath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";
import { spilledRowText } from "./layout-checks";
import { recordRows } from "./record-rows";
import { clickHydrated, e2eAppMode, expectHydrated } from "./workspace-switching";

/** More entries than a phone shows at once and fewer than one page of a list holds. */
const ENTRIES = 16;
/** A group of a grouped list shows its first ten records. */
const GROUP_ENTRIES = 10;
/** The first entry of a list says more than one line of a phone holds, in words or without a gap. */
const LONG_NAME = "1 for existing customers whose maintenance contracts run out at the end of the quarter";
const LONG_ADDRESS = "1/workspaces/bergmann-wirtschaftsberatung/customer-maintenance-contract-renewed";
const SWIPE_STEPS = 12;
const PHONES = [
  { width: 360, height: 640 },
  { width: 390, height: 664 },
];
const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };

type RecordRef = { typeId: string; recordId: string };
type PhoneList = {
  name: string;
  path: string;
  entries?: number;
  rows?: (page: Page) => Locator;
  open?: (page: Page) => Promise<void>;
  viewport?: { width: number; height: number };
};

/** On a wide window these lists are tables. */
const LISTS_WITH_COLUMNS: PhoneList[] = [
  { name: "trash", path: "/trash" },
  { name: "members", path: "/settings/members" },
  { name: "roles", path: "/settings/roles" },
  { name: "webhooks", path: "/settings/webhooks" },
  { name: "webhook log", path: "/settings/webhook-deliveries" },
  { name: "incoming webhooks", path: "/settings/incoming-webhooks" },
  { name: "automations", path: "/automations" },
];

test.skip(({ browserName }) => browserName !== "chromium", "Only Chromium lets a test draw a finger over the screen");

/** One organization with all the deals linked to it. */
async function createDeals(page: Page, database: Client, companyId: string) {
  const id = (key: string) => presetId(companyId, key);
  const model = await readModel(database, companyId);
  const create = async (mutation: Record<string, unknown>) => {
    const created = await postOk(page, "/api/v1/records/mutate", {
      expectedRevision: model.revision,
      idempotencyKey: randomUUID(),
      mutation: { action: "create", ...mutation },
    });
    return created.refs[0] as RecordRef;
  };
  const organization = await create({
    typeId: id("organization"),
    fields: [{ fieldId: id("organization.name"), value: { kind: "text", value: "Phone organization" } }],
  });
  for (let index = 1; index <= ENTRIES; index++)
    await create({
      typeId: id("deal"),
      fields: [
        { fieldId: id("deal.name"), value: { kind: "text", value: `Phone deal ${index}` } },
        { fieldId: id("deal.stage"), value: { kind: "select", value: id("deal.stage.new") } },
      ],
      links: [{ relationId: id("deal.organizations"), direction: "outgoing", record: organization }],
    });
  return organization;
}

async function fillOtherLists(database: Client, { companyId, userId }: BrowserWorkspace) {
  const id = (key: string) => presetId(companyId, key);
  const name = `CASE n WHEN 1 THEN '${LONG_NAME}' ELSE n::text END`;
  const address = `'https://hooks.example.test/'||CASE n WHEN 1 THEN '${LONG_ADDRESS}' ELSE n::text END`;
  await database.query(
    `INSERT INTO "User" (id,"companyId","roleId",email,"firstName","lastName",status,"agreeToTerms","updatedAt")
     SELECT gen_random_uuid(),"companyId","roleId",'phone-'||n||'-'||email,'Phone','Member '||${name},'active',true,NOW()
     FROM "User",generate_series(1,$2::int) n WHERE id=$1`,
    [userId, ENTRIES],
  );
  await database.query(
    `INSERT INTO "UserRole" (id,"companyId",name,"updatedAt")
     SELECT gen_random_uuid(),$1,'Phone role '||${name},NOW() FROM generate_series(1,$2::int) n`,
    [companyId, ENTRIES],
  );
  await database.query(
    `INSERT INTO "Webhook" (id,"companyId",url,events,enabled,"updatedAt")
     SELECT gen_random_uuid(),$1,${address},ARRAY['record.created'],false,NOW()
     FROM generate_series(1,$2::int) n`,
    [companyId, ENTRIES],
  );
  await database.query(
    `INSERT INTO "WebhookDelivery" (id,"companyId",url,event,"requestBody",status,success,"nextAttemptAt")
     SELECT gen_random_uuid(),$1,${address},'record.created','{}','success',true,NULL
     FROM generate_series(1,$2::int) n`,
    [companyId, ENTRIES],
  );
  await database.query(
    `INSERT INTO "IncomingWebhook" (id,"companyId","typeId",name,"createdById",mapping,"updatedAt")
     SELECT gen_random_uuid(),$1,$3,'Phone webhook '||${name},$4,$5::jsonb,NOW() FROM generate_series(1,$2::int) n`,
    [
      companyId,
      ENTRIES,
      id("deal"),
      userId,
      JSON.stringify({ mode: "create", matchFieldId: null, fields: [{ path: "name", fieldId: id("deal.name") }] }),
    ],
  );
  await database.query(
    `INSERT INTO "AutomationRule" (id,"companyId","ownerUserId",name,enabled,"triggerKind",trigger,effects,"updatedAt")
     SELECT gen_random_uuid(),$1,$3,'Phone automation '||${name},false,'messageReceived',$4::jsonb,$5::jsonb,NOW()
     FROM generate_series(1,$2::int) n`,
    [
      companyId,
      ENTRIES,
      userId,
      JSON.stringify({ kind: "messageReceived", channel: "any" }),
      JSON.stringify([
        {
          kind: "notify",
          recipients: { ruleOwner: true, assignees: false, userIds: [] },
          notificationKind: "ruleAlert",
          title: "Phone",
        },
      ]),
    ],
  );
  await database.query(
    `INSERT INTO "WikiPage" (id,"companyId",title,markdown,"updatedAt")
     SELECT gen_random_uuid(),$1,'Phone page '||n,'Text',NOW() FROM generate_series(1,$2::int) n`,
    [companyId, ENTRIES],
  );
  await database.query(
    `INSERT INTO "TrashItem" ("companyId",id,kind,"targetId",label,"expiresAt","batchId")
     SELECT $1,gen_random_uuid(),'wikiPage',gen_random_uuid(),'Phone page '||${name},NOW()+interval '30 days',gen_random_uuid()
     FROM generate_series(1,$2::int) n`,
    [companyId, ENTRIES],
  );
  const accountId = randomUUID();
  await database.query(
    `INSERT INTO "ConnectedAccount" (id,"companyId","userId","unipileAccountId",provider,status,"hasMessaging","updatedAt")
     VALUES ($1,$2,$3,$4,'mail','ok',true,NOW())`,
    [accountId, companyId, userId, randomUUID()],
  );
  await database.query(
    `INSERT INTO "MessagingThread" (id,"companyId","connectedAccountId","unipileThreadId",provider,state,subject,"lastMessageAt","updatedAt")
     SELECT gen_random_uuid(),$1,$3,gen_random_uuid(),'mail','open','Phone message '||n,NOW(),NOW()
     FROM generate_series(1,$2::int) n`,
    [companyId, ENTRIES, accountId],
  );
}

function phoneLists(companyId: string, organization: RecordRef): PhoneList[] {
  const deals = `/records/${presetId(companyId, "deal")}`;
  const byStage = `groupBy=${presetId(companyId, "deal.stage")}`;
  return [
    { name: "records", path: deals },
    { name: "records as a table with the phone on its side", path: deals, viewport: PHONE_ON_ITS_SIDE },
    { name: "records in groups", path: `${deals}?${byStage}`, entries: GROUP_ENTRIES },
    {
      name: "board",
      path: `${deals}?viewMode=card&${byStage}`,
      entries: GROUP_ENTRIES,
      rows: (page) => page.locator('[data-slot="kanban-root"] [data-item-id]'),
    },
    {
      name: "linked records in a sheet",
      path: `/records/${organization.typeId}/${organization.recordId}`,
      rows: (page) => recordRows(page.locator("[data-linked-records-table]")),
      open: (page) => clickHydrated(page.getByRole("button", { name: /^\+\d+ more$/u })),
    },
    ...LISTS_WITH_COLUMNS,
    {
      name: "audit log",
      path: "/settings/activity",
      rows: (page) => page.locator('[data-slot="feed-container"] li'),
    },
    {
      name: "knowledge base",
      path: "/wiki",
      rows: (page) => page.getByRole("navigation", { name: "Knowledge Base pages", exact: true }).getByRole("listitem"),
    },
    ...(e2eAppMode() === "self-hosted"
      ? []
      : [{ name: "inbox", path: "/inbox", rows: (page: Page) => page.locator("#inbox-thread-list > *") }]),
  ];
}

/** Whether a finger could touch the upper and the lower end of the row where it stands now. */
function inReach(row: Locator) {
  return row.evaluate((element) => {
    const { left, top, bottom } = element.getBoundingClientRect();
    return [top + 4, bottom - 4].every((y) => element.contains(document.elementFromPoint(left + 24, y)));
  });
}

/** The part of the list that shows: the frames around the row, cut to the screen. */
function visibleFrame(row: Locator) {
  return row.evaluate((element) => {
    const frame = { top: 0, bottom: window.innerHeight };
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY === "visible") continue;
      const { top, bottom } = parent.getBoundingClientRect();
      frame.top = Math.max(frame.top, top);
      frame.bottom = Math.min(frame.bottom, bottom);
    }
    return frame;
  });
}

/**
 * Touches the browser takes for a finger's. A click or a scripted scroll also moves a frame that a finger cannot move.
 * The first move goes out with the landing: a finger that rests on a card of the board picks it up.
 */
async function swipe(finger: CDPSession, x: number, from: number, to: number) {
  const touch = (type: "touchStart" | "touchMove", step: number) =>
    finger.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: [{ x, y: from + ((to - from) * step) / SWIPE_STEPS }],
    });
  await Promise.all([touch("touchStart", 0), touch("touchMove", 1)]);
  for (let step = 2; step <= SWIPE_STEPS; step++) await touch("touchMove", step);
  await finger.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** Where the row stands once the list has come to rest. */
function restingPlace(row: Locator) {
  return row.evaluate(async (element) => {
    let place = Number.NaN;
    for (let still = 0; still < 5; ) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const { top } = element.getBoundingClientRect();
      still = top === place ? still + 1 : 0;
      place = top;
    }
    return place;
  });
}

/** Swipes over the list until the row is in reach; false when the list no longer follows the finger. */
async function swipeTo(page: Page, finger: CDPSession, row: Locator, direction: "up" | "down") {
  const { top, bottom } = await visibleFrame(row);
  const edge = (bottom - top) / 5;
  const [from, to] = direction === "up" ? [bottom - edge, top + edge] : [top + edge, bottom - edge];
  let before = await restingPlace(row);
  while (!(await inReach(row))) {
    await swipe(finger, page.viewportSize()!.width / 2, from, to);
    const after = await restingPlace(row);
    if (after === before) return false;
    before = after;
  }
  return true;
}

for (const phone of PHONES) {
  test.describe(`${phone.width} px wide`, () => {
    test.use({ viewport: phone, hasTouch: true, isMobile: true });

    test("a finger reaches the last row of every list and comes back to the first", async ({
      page,
      database,
      workspace,
    }) => {
      test.setTimeout(300000);
      const errors = collectPageErrors(page);
      const organization = await createDeals(page, database, workspace.companyId);
      await fillOtherLists(database, workspace);
      const finger = await page.context().newCDPSession(page);
      for (const list of phoneLists(workspace.companyId, organization))
        await test.step(list.name, async () => {
          await page.setViewportSize(list.viewport ?? phone);
          await page.goto(pagePath(page, list.path));
          await list.open?.(page);
          const rows = (list.rows ?? recordRows)(page);
          await expect.poll(() => rows.count(), list.name).toBeGreaterThanOrEqual(list.entries ?? ENTRIES);
          await expectHydrated(rows.last());
          const address = page.url();
          expect.soft(await inReach(rows.last()), `${list.name}: is longer than the screen`).toBe(false);
          expect.soft(await swipeTo(page, finger, rows.last(), "up"), `${list.name}: the last row`).toBe(true);
          expect.soft(await swipeTo(page, finger, rows.first(), "down"), `${list.name}: the first row`).toBe(true);
          expect.soft(page.url(), `${list.name}: a swipe opens nothing`).toBe(address);
        });
      expect(errors).toEqual([]);
    });

    test("lists with columns show rows instead of a table, and a row holds long names and addresses", async ({
      page,
      database,
      workspace,
    }) => {
      const errors = collectPageErrors(page);
      const main = page.locator("main");
      await fillOtherLists(database, workspace);
      for (const list of LISTS_WITH_COLUMNS)
        await test.step(list.name, async () => {
          await page.goto(pagePath(page, list.path));
          await expect.poll(() => recordRows(page).count(), list.name).toBeGreaterThanOrEqual(ENTRIES);
          expect.soft(await main.getByRole("table").count(), `${list.name}: tables`).toBe(0);
          expect.soft(await spilledRowText(main), `${list.name}: outside its row`).toEqual([]);
        });
      expect(errors).toEqual([]);
    });

    test("a swipe that starts on a chip with a menu scrolls the list and a tap opens the menu", async ({
      page,
      database,
      companyId,
    }) => {
      const errors = collectPageErrors(page);
      await createDeals(page, database, companyId);
      await page.goto(pagePath(page, `/records/${presetId(companyId, "deal")}`));
      const stages = page.locator("[data-phone-rows]").getByRole("button", { name: "Edit Stage", exact: true });
      await expect(stages).toHaveCount(ENTRIES);
      await expectHydrated(stages.first());
      const address = page.url();
      const finger = await page.context().newCDPSession(page);
      const before = await restingPlace(stages.nth(1));
      const { x, y, width, height } = (await stages.nth(1).boundingBox())!;
      await swipe(finger, x + width / 2, y + height / 2, y + height / 2 - 150);
      expect(await restingPlace(stages.nth(1))).toBeLessThan(before);
      await expect(page.getByRole("menu")).toHaveCount(0);
      await stages.nth(3).tap();
      await expect(page.getByRole("menuitemradio", { name: "Qualified", exact: true })).toBeVisible();
      expect(page.url()).toBe(address);
      expect(errors).toEqual([]);
    });
  });
}
