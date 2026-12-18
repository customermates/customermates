import { randomUUID } from "node:crypto";

import type { Page, TestInfo } from "@playwright/test";
import type { Client } from "pg";

import { signedIdToken } from "../../core/utils/signed-id";
import { appPath, publicPath } from "./app-paths";
import { expectNotFoundDocuments } from "./browser-diagnostics";
import { expect, test } from "./fixtures";
import { anonymous } from "./view-sharing-helpers";
import { e2eAppMode } from "./workspace-switching";

const VIEWPORTS = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1280, height: 600 },
];

const SCHEMES = ["light", "dark"] as const;

type Overflow = { scroll: number; wide: string[] };

async function sidewaysOverflow(page: Page): Promise<Overflow> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const hidden = (element: Element) => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.visibility === "hidden" || style.display === "none") return true;
        if (node !== element && /(hidden|auto|scroll|clip)/u.test(style.overflowX)) return true;
      }
      return false;
    };
    const wide = [...document.body.querySelectorAll<HTMLElement>("*")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && (box.right > width + 1 || box.left < -1) && !hidden(element);
      })
      .map((element) => `${element.tagName.toLowerCase()}#${element.id}.${String(element.className).slice(0, 80)}`)
      .slice(0, 5);
    return { scroll: document.documentElement.scrollWidth - width, wide };
  });
}

async function capture(page: Page, testInfo: TestInfo, name: string, path: string, problems: string[]) {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const colorScheme of SCHEMES) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await sidewaysOverflow(page);
      if (overflow.scroll > 0 || overflow.wide.length)
        problems.push(`${name} ${viewport.width}x${viewport.height} ${colorScheme}: ${JSON.stringify(overflow)}`);
      const file = `${name}-${viewport.width}x${viewport.height}-${colorScheme}.png`;
      const output = testInfo.outputPath(file);
      await page.screenshot({ path: output });
      await testInfo.attach(file, { path: output, contentType: "image/png" });
    }
  }
}

async function publicFormToken(database: Client, owner: { companyId: string; userId: string }) {
  const type = await database.query<{ id: string; fieldId: string }>(
    'SELECT id, definition->>\'primaryFieldId\' AS "fieldId" FROM "RecordTypeDefinition" WHERE "companyId"=$1 AND NOT archived AND NOT embedded AND definition->>\'primaryFieldId\' IS NOT NULL ORDER BY position LIMIT 1',
    [owner.companyId],
  );
  const list = type.rows[0];
  if (!list) return null;
  const id = randomUUID();
  await database.query(
    'INSERT INTO "PublicForm"(id,"companyId","typeId",name,"createdById",enabled,config,"updatedAt") VALUES($1,$2,$3,\'Contact form\',$4,true,$5,now()) ON CONFLICT DO NOTHING',
    [
      id,
      owner.companyId,
      list.id,
      owner.userId,
      JSON.stringify({
        title: "Get in touch",
        description: "Tell us what you need and we answer within a working day.",
        submitLabel: "Send",
        fields: [{ fieldId: list.fieldId, label: "Your name", helpText: null, required: true }],
        person: null,
        consent: null,
        success: { message: "Thank you.", redirectUrl: null },
        locale: null,
      }),
    ],
  );
  return signedIdToken("public-form-link", id, process.env.BETTER_AUTH_SECRET);
}

async function publicLinkToken(database: Client, owner: { companyId: string; userId: string }) {
  const view = await database.query<{ id: string }>('SELECT id FROM "DataView" WHERE "companyId"=$1 LIMIT 1', [
    owner.companyId,
  ]);
  if (!view.rows[0]) return null;
  const id = randomUUID();
  await database.query('INSERT INTO "PublicViewLink"(id,"companyId","viewId","createdById") VALUES($1,$2,$3,$4)', [
    id,
    owner.companyId,
    view.rows[0].id,
    owner.userId,
  ]);
  return signedIdToken("public-view-link", id, process.env.BETTER_AUTH_SECRET);
}

async function bookingManageToken(database: Client, owner: { companyId: string; userId: string }) {
  const accountId = randomUUID();
  const calendarId = randomUUID();
  const linkId = randomUUID();
  const manageToken = `e2e${randomUUID().replace(/-/gu, "")}`;
  const startsAt = new Date(Date.now() + 3 * 86_400_000);
  await database.query(
    'INSERT INTO "ConnectedAccount"(id,"companyId","userId","unipileAccountId",provider,status,"hasMessaging","hasCalendar","emailAddress","displayName","updatedAt") VALUES($1,$2,$3,$4,\'google\',\'ok\',true,true,\'owner@synthetic.test\',\'Owner\',now())',
    [accountId, owner.companyId, owner.userId, `e2e_local_${accountId}`],
  );
  await database.query(
    'INSERT INTO "Calendar"(id,"companyId","connectedAccountId","unipileCalendarId",name,"updatedAt") VALUES($1,$2,$3,$4,\'Work\',now())',
    [calendarId, owner.companyId, accountId, `e2e_local_${calendarId}`],
  );
  await database.query(
    'INSERT INTO "BookingLink"(id,"companyId","userId","calendarId",token,title,"durationMinutes","timeZone","workingHours","updatedAt") VALUES($1,$2,$3,$4,$5,\'Intro call\',30,\'UTC\',\'{}\',now())',
    [linkId, owner.companyId, owner.userId, calendarId, `e2e${randomUUID().replace(/-/gu, "")}`],
  );
  await database.query(
    'INSERT INTO "Booking"(id,"companyId","bookingLinkId","hostUserId","manageToken",status,"inviteeName","inviteeEmail","startsAt","endsAt","timeZone","updatedAt") VALUES($1,$2,$3,$4,$5,\'confirmed\',\'Vera Visitor\',\'vera@synthetic.test\',$6,$7,\'UTC\',now())',
    [
      randomUUID(),
      owner.companyId,
      linkId,
      owner.userId,
      manageToken,
      startsAt,
      new Date(startsAt.getTime() + 1_800_000),
    ],
  );
  return manageToken;
}

test.describe("layout audit", () => {
  test.skip(
    ({ browserName, isMobile }) => browserName !== "chromium" || isMobile,
    "One desktop engine is enough for the screenshot audit; every viewport is set explicitly",
  );

  test("public and centred-card pages fit every width without sideways scrolling", async ({
    browser,
    database,
    workspace,
  }, testInfo) => {
    test.setTimeout(900_000);
    const problems: string[] = [];
    const visitor = await anonymous(browser, testInfo);
    expectNotFoundDocuments(visitor.page);
    const form = await publicFormToken(database, workspace);
    const link = await publicLinkToken(database, workspace);
    const manage = e2eAppMode() === "cloud" ? await bookingManageToken(database, workspace) : null;
    const pages: Array<[string, string]> = [
      ["sign-in", publicPath("/auth/signin")],
      ["sign-up", publicPath("/auth/signup")],
      ["forgot-password", publicPath("/auth/forgot-password")],
      ["verify-email", publicPath("/auth/verify-email")],
      ["pending", publicPath("/auth/pending")],
      ["auth-error", publicPath("/auth/error")],
      ["invitation", publicPath(`/invitation/${randomUUID().replace(/-/gu, "")}`)],
      ...(form ? ([["public-form", publicPath(`/f/${form}`)]] as Array<[string, string]>) : []),
      ...(link ? ([["public-link", publicPath(`/p/${link}`)]] as Array<[string, string]>) : []),
      ...(manage ? ([["booking-manage", publicPath(`/book/manage/${manage}`)]] as Array<[string, string]>) : []),
    ];
    for (const [name, path] of pages) await capture(visitor.page, testInfo, name, path, problems);
    await visitor.close();

    expect(problems).toEqual([]);
  });

  test("the app shell, the calendar's booking panel and the booking editor fit every width", async ({
    page,
    database,
    workspace,
  }, testInfo) => {
    test.setTimeout(900_000);
    const problems: string[] = [];
    if (e2eAppMode() === "cloud") await bookingManageToken(database, workspace);
    for (const [name, path] of [
      ["app-shell", appPath(workspace.slug, "/dashboard")],
      ["onboarding", publicPath("/onboarding")],
      ["legal-update", publicPath("/legal-update")],
      ["booking-panel", appPath(workspace.slug, "/calendar?panel=booking")],
    ] as const)
      await capture(page, testInfo, name, path, problems);

    if (e2eAppMode() === "cloud") {
      const before = await database.query<{ status: string }>(
        'SELECT status FROM "Subscription" WHERE "companyId"=$1',
        [workspace.companyId],
      );
      await database.query('UPDATE "Subscription" SET status=\'unPaid\' WHERE "companyId"=$1', [workspace.companyId]);
      await capture(page, testInfo, "subscription-expired", appPath(workspace.slug, "/subscription-expired"), problems);
      await database.query('UPDATE "Subscription" SET status=$2::"SubscriptionStatus" WHERE "companyId"=$1', [
        workspace.companyId,
        before.rows[0]?.status ?? "active",
      ]);
    }

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const colorScheme of SCHEMES) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await page.goto(appPath(workspace.slug, "/calendar?panel=booking"));
        const create = page.locator("#booking-new");
        if (e2eAppMode() !== "cloud") continue;
        await expect(create).toBeEnabled();
        await create.click();
        const dialog = page.getByRole("dialog").filter({ hasNot: page.locator("[data-booking-panel]") });
        await expect(dialog.locator("#title")).toBeVisible();
        await dialog.evaluate((element) =>
          Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
        );
        await expect
          .poll(() =>
            dialog.evaluate((element) => {
              let opacity = 1;
              for (let node: Element | null = element; node; node = node.parentElement)
                opacity *= Number(getComputedStyle(node).opacity);
              const transform = getComputedStyle(element).transform;
              return opacity === 1 && (transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)");
            }),
          )
          .toBe(true);
        const overflow = await sidewaysOverflow(page);
        if (overflow.scroll > 0 || overflow.wide.length)
          problems.push(
            `booking-editor ${viewport.width}x${viewport.height} ${colorScheme}: ${JSON.stringify(overflow)}`,
          );
        const file = `booking-editor-${viewport.width}x${viewport.height}-${colorScheme}.png`;
        const output = testInfo.outputPath(file);
        await page.screenshot({ path: output });
        await testInfo.attach(file, { path: output, contentType: "image/png" });

        await dialog.locator("#booking-bookable-from").scrollIntoViewIfNeeded();
        await expect(dialog.locator("#booking-blocked-date")).toBeVisible();
        const availability = `booking-editor-availability-${viewport.width}x${viewport.height}-${colorScheme}.png`;
        const availabilityOutput = testInfo.outputPath(availability);
        await page.screenshot({ path: availabilityOutput });
        await testInfo.attach(availability, { path: availabilityOutput, contentType: "image/png" });
      }
    }

    expect(problems).toEqual([]);
  });
});
