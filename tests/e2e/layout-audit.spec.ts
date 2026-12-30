import { randomUUID } from "node:crypto";

import type { Locator, Page, TestInfo } from "@playwright/test";
import type { Client } from "pg";

import { signedIdToken } from "../../core/utils/signed-id";
import { APP_LOCALES } from "../../i18n/locale-registry";
import { appPath, publicPath } from "./app-paths";
import { addBooking, addBookingPage, addCalendar, connectCalendarAccount } from "./booking-pages";
import { expectNotFoundDocuments } from "./browser-diagnostics";
import { expect, test } from "./fixtures";
import { cutControls, LAYOUT_VIEWPORTS as VIEWPORTS, sidewaysOverflow } from "./layout-checks";
import { announceChangedTerms, withdrawChangedTerms } from "./legal-notice";
import { signInAsNewLogin } from "./onboarding-login";
import { anonymous } from "./view-sharing-helpers";
import { addBrowserWorkspace } from "./workspace";
import { e2eAppMode } from "./workspace-switching";

const SCHEMES = ["light", "dark"] as const;

// A page that sends its visitor elsewhere can do so after its document has loaded: a redirect thrown below a loading
// boundary arrives in the stream as a refresh tag, and Next.js follows it about a second later. Until then the address
// is still the old one. Each capture therefore names the path it lands on and reads the address only when neither a
// loading view nor such a tag is left, so it measures the page it names.
async function capture(
  page: Page,
  testInfo: TestInfo,
  name: string,
  path: string,
  problems: string[],
  landsOn = new URL(path, "http://localhost").pathname,
) {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const colorScheme of SCHEMES) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.goto(path);
      await expect(page.locator('[data-page-state="loading"], #__next-page-redirect')).toHaveCount(0);
      await expect(page).toHaveURL((url) => url.pathname === landsOn);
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
  const { calendarId } = await connectCalendarAccount(database, owner);
  const link = await addBookingPage(database, owner, calendarId);
  return addBooking(database, owner, link.id, {
    startsAt: new Date(Date.now() + 3 * 86_400_000),
    inviteeName: "Vera Visitor",
    inviteeEmail: "vera@synthetic.test",
  });
}

/**
 * What nobody can read in full in a form: controls that a frame cuts, groups wider than their place, times without room
 * for their button and chosen values that end in the middle of a letter.
 */
async function unreadableFields(form: Locator): Promise<string[]> {
  const unreadable = await form.evaluate((root) => {
    const widthOf = (element: Element) => Math.round(element.getBoundingClientRect().width);
    const groups = [...root.querySelectorAll("fieldset")].filter(
      (group) => widthOf(group) > widthOf(group.parentElement!),
    );
    const times = [...root.querySelectorAll('input[type="time"]')].filter((field) => {
      const room = widthOf(field);
      field.setAttribute("style", "position: absolute; width: max-content");
      const needed = widthOf(field);
      field.removeAttribute("style");
      return room < needed;
    });
    const values = [...root.querySelectorAll('[data-slot="select-value"]')].filter((value) => {
      const { display, textOverflow } = getComputedStyle(value);
      const endsInEllipsis = display === "block" && textOverflow === "ellipsis";
      return value.scrollWidth > value.clientWidth && !endsInEllipsis;
    });
    return [...groups, ...times, ...values].map(
      (element) => element.getAttribute("aria-label") || (element.textContent ?? "").slice(0, 60),
    );
  });
  return [...(await cutControls(form)), ...unreadable];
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
    // The pending card needs a signed-in account waiting for approval; a visitor without one is sent to sign-in, which
    // is audited here already.
    const pages: Array<[string, string, string?]> = [
      ["sign-in", publicPath("/auth/signin")],
      ["sign-up", publicPath("/auth/signup")],
      ["forgot-password", publicPath("/auth/forgot-password")],
      ["verify-email", publicPath("/auth/verify-email")],
      ["auth-error", publicPath("/auth/error")],
      ["invitation", publicPath(`/invitation/${randomUUID().replace(/-/gu, "")}`), publicPath("/auth/error")],
      ...(form ? ([["public-form", publicPath(`/f/${form}`)]] as Array<[string, string]>) : []),
      ...(link ? ([["public-link", publicPath(`/p/${link}`)]] as Array<[string, string]>) : []),
      ...(manage ? ([["booking-manage", publicPath(`/book/manage/${manage}`)]] as Array<[string, string]>) : []),
    ];
    for (const [name, path, landsOn] of pages) await capture(visitor.page, testInfo, name, path, problems, landsOn);
    await visitor.close();

    const login = await anonymous(browser, testInfo);
    await signInAsNewLogin(login.page.context(), database, { emailVerified: true, name: "Layout Audit" });
    await capture(login.page, testInfo, "onboarding", publicPath("/onboarding"), problems);
    await login.close();

    expect(problems).toEqual([]);
  });

  test("the app shell, the calendar's booking panel and the booking editor fit every width", async ({
    page,
    database,
    workspace,
  }, testInfo) => {
    test.setTimeout(900_000);
    const problems: string[] = [];
    if (e2eAppMode() === "cloud") {
      await bookingManageToken(database, workspace);
      const address = "anna.bergmann-hoffmeister@bergmann-wirtschaftsberatung.test";
      const { accountId } = await connectCalendarAccount(database, workspace, address);
      await addCalendar(database, workspace, accountId, "Feiertage und Kalenderwochen in Deutschland");
    }
    for (const [name, path] of [
      ["app-shell", appPath(workspace.slug, "/dashboard")],
      ["booking-panel", appPath(workspace.slug, "/calendar?panel=booking")],
    ] as const)
      await capture(page, testInfo, name, path, problems);

    if (e2eAppMode() === "cloud") {
      await announceChangedTerms(database, workspace);
      await capture(page, testInfo, "legal-update", appPath(workspace.slug, "/legal-update"), problems);
      await withdrawChangedTerms(database, workspace.companyId);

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

    for (const viewport of e2eAppMode() === "cloud" ? VIEWPORTS : []) {
      await page.setViewportSize(viewport);
      for (const colorScheme of SCHEMES) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await page.goto(appPath(workspace.slug, "/calendar?panel=booking"));
        const create = page.locator("#booking-new");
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
        const unreadable = await unreadableFields(dialog.locator("[data-booking-layout]"));
        if (unreadable.length)
          problems.push(`booking-editor ${viewport.width} ${colorScheme}, cut: ${unreadable.join(", ")}`);
      }
    }

    expect(problems).toEqual([]);
  });

  test("no settings page cuts a control on a narrow screen, however long the words of a language are", async ({
    page,
    database,
    workspace,
  }) => {
    test.setTimeout(300_000);
    const main = page.locator("main");
    const everyPage = expect.configure({ soft: true, timeout: 2_000 });
    // The row of another workspace on a trial is the longest one: its plan with the days left, "Switch" and "Leave".
    const other = await addBrowserWorkspace(database, workspace);
    await database.query(
      `UPDATE "Subscription" SET status='trial',"trialEndDate"=NOW() + INTERVAL '12 days' WHERE "companyId"=ANY($1::text[])`,
      [[workspace.companyId, other.companyId]],
    );
    for (const language of APP_LOCALES) {
      await database.query('UPDATE "User" SET "displayLanguage"=$1::"Locale" WHERE id=$2', [
        language,
        workspace.userId,
      ]);
      for (const name of ["general", "profile", "workspaces", "connections", "agents"]) {
        await page.goto(appPath(workspace.slug, `/settings/${name}`, language));
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        await expect(main.locator("[data-settings-panel]").first()).toBeVisible();
        await page.waitForLoadState("networkidle");
        for (const viewport of VIEWPORTS.filter(({ width }) => width === 360 || width === 768)) {
          await page.setViewportSize(viewport);
          await everyPage
            .poll(() => cutControls(main), { message: `${name}, ${language}, ${viewport.width} px` })
            .toEqual([]);
        }
      }
    }
  });
});
