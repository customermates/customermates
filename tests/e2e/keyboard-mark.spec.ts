import type { Locator } from "@playwright/test";

import { presetId } from "../../features/records/crm-preset";
import { createRecord } from "./api";
import { companyPath } from "./app-paths";
import { addFromConfigure, openConfigure } from "./configure";
import { collectPageErrors, desktopOnly, expect, test } from "./fixtures";
import { unclearKeyboardMarks } from "./layout-checks";
import { recordWindow } from "./record-rows";
import { openMenu } from "./sidebar";
import { expectHydrated } from "./workspace-switching";

const RING_INSIDE = /0px 0px 0px 3px inset/u;

/** After a click Safari and Firefox take a focus from a script for one of the mouse, unless the script says otherwise. */
async function reachWithKeyboard(control: Locator) {
  await control.evaluate((element: HTMLElement) => element.focus({ focusVisible: true } as FocusOptions));
}

async function expectLine(control: Locator, { width, offset }: { width: string; offset: string }) {
  const ring = await control.evaluate((element) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--ring)";
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  await expect(control).toHaveCSS("outline-style", "solid");
  await expect(control).toHaveCSS("outline-width", width);
  await expect(control).toHaveCSS("outline-offset", offset);
  await expect(control).toHaveCSS("outline-color", ring);
}

/** What is light at rest shows a line at its edge and a soft ring inside. */
async function expectKeyboardEdge(control: Locator) {
  await expectLine(control, { width: "1px", offset: "-1px" });
  await expect(control).toHaveCSS("box-shadow", RING_INSIDE);
}

async function expectNoMark(control: Locator) {
  await expect(control).toHaveCSS("outline-style", "none");
  await expect(control).not.toHaveCSS("box-shadow", RING_INSIDE);
}

/** Reaches a filled control as the keyboard does and expects the whole line around it. */
async function expectKeyboardLine(control: Locator) {
  await reachWithKeyboard(control);
  await expectLine(control, { width: "2px", offset: "2px" });
  expect(await unclearKeyboardMarks(control)).toEqual({ reached: 1, unclear: [] });
}

test("the boxes, buttons and rows of a list show where the keyboard is", async ({ page, companyId }) => {
  desktopOnly("A phone shows rows without boxes and has no tab key");
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "service")}`));
  const add = page.locator("#records-add");
  await expectHydrated(add);
  await expectKeyboardLine(add);
  await page.keyboard.press("Enter");
  const drawer = recordWindow(page);
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill("Marked service");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();

  const box = page.getByRole("row").filter({ hasText: "Marked service" }).getByRole("checkbox");
  await expectKeyboardLine(box);
  await page.keyboard.press("Space");
  await expect(box).toBeChecked();
  await expectKeyboardLine(box);
  await expectKeyboardLine(page.getByRole("checkbox", { name: "Select all rows", exact: true }));

  await page.locator("#mass-delete").click();
  const confirm = page.getByRole("alertdialog").locator("#confirm-delete");
  await expect(confirm).toBeEnabled();
  await expectKeyboardLine(confirm);
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  const row = page.locator("li[data-row-id]").filter({ hasText: "Marked service" });
  await expect(row).toBeVisible();
  const opener = row.getByRole("link", { name: "Marked service", exact: true });
  await reachWithKeyboard(opener);
  await expectKeyboardEdge(opener);
  expect(errors).toEqual([]);
});

test("a list that is sorted or turned over keeps the keyboard and says what it shows", async ({ page, companyId }) => {
  desktopOnly("A phone shows rows without a head and has no tab key");
  test.setTimeout(180_000);
  const errors = collectPageErrors(page);
  const list = companyPath(companyId, `/records/${presetId(companyId, "service")}?viewMode=table`);
  await page.goto(list);
  for (let index = 1; index <= 26; index++)
    await createRecord(page, companyId, "service", { name: `Service ${String(index).padStart(2, "0")}` });
  await page.goto(list);
  const status = page.locator("main [data-list-refresh-status]");
  const sort = page.getByRole("columnheader").getByRole("button", { name: "Name", exact: true });
  await expectHydrated(sort);
  await reachWithKeyboard(sort);
  for (const direction of ["ascending", "descending"]) {
    await page.keyboard.press("Enter");
    await expect(status).toHaveText(`Sorted by Name, ${direction}`);
    await expect(sort).toBeFocused();
  }

  const next = page.getByRole("button", { name: "Next page", exact: true });
  await reachWithKeyboard(next);
  await page.keyboard.press("Enter");
  await expect(status).toHaveText(/^26\D+26\D+26$/u);
  await expect(page.getByRole("row").filter({ hasText: "Service 01" })).toBeVisible();
  await expect(next).toBeFocused();
  expect(errors).toEqual([]);
});

test("every control of a list and of a record shows one whole mark when the keyboard reaches it", async ({
  page,
  companyId,
}) => {
  test.setTimeout(180_000);
  const errors = collectPageErrors(page);
  const id = (key: string) => presetId(companyId, key);
  const organization = await createRecord(page, companyId, "organization", { name: "Marked organization" });
  const contact = await createRecord(
    page,
    companyId,
    "contact",
    { firstName: "Marked", lastName: "Contact" },
    {
      identities: [{ provider: "mail", value: "marked.contact@example.com" }],
      links: [{ relationId: id("contact.organizations"), direction: "outgoing", record: organization }],
    },
  );

  const list = `/records/${id("contact")}`;
  const onPhone = [
    { place: "in the rows of a phone", width: 390, path: list },
    { place: "on a record on a phone", width: 390, path: `${list}/${contact.recordId}` },
  ];
  const onDesktop = [
    { place: "in a table", width: 1024, path: `${list}?viewMode=table` },
    { place: "on a record", width: 1440, path: `${list}/${contact.recordId}` },
  ];
  for (const { place, width, path } of test.info().project.use.isMobile ? onPhone : [...onPhone, ...onDesktop]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(companyPath(companyId, path));
    const main = page.locator("main");
    await expect(main.getByText("Marked organization").first()).toBeVisible();
    await expectHydrated(main.getByRole("button").first());
    const { reached, unclear } = await unclearKeyboardMarks(main);
    expect.soft(reached, place).toBeGreaterThan(5);
    expect.soft(unclear, place).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test("a switch shows where the keyboard is, on and off", async ({ page, companyId }) => {
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/settings/general"));
  const control = page.locator("#settings-general-public-links");
  await expectHydrated(control);
  const checked = await control.isChecked();
  await expectKeyboardLine(control);
  await page.keyboard.press("Space");
  await expect(control).toBeChecked({ checked: !checked });
  await expect(control).toBeEnabled();
  await expectKeyboardLine(control);
  expect(errors).toEqual([]);
});

test("the calendar to jump to a date opens on its day, and one sees it", async ({ page, companyId }) => {
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/calendar"));
  const jump = page.locator("[data-planner-jump]");
  await expectHydrated(jump);
  await jump.focus();
  await page.keyboard.press("Enter");
  const day = page.locator('[role="grid"] [data-selected-single="true"]');
  await expect(day).toBeFocused();
  await expectKeyboardLine(day);
  expect(errors).toEqual([]);
});

test("a field, a select and its open list show where the keyboard is, also in the contrast mode of Windows", async ({
  page,
  companyId,
}) => {
  desktopOnly("A phone has neither a tab key nor a contrast mode");
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/settings/profile"));
  const field = page.locator("#settings-profile-first-name");
  const select = page.getByRole("combobox").first();
  await expectHydrated(select);
  await expectNoMark(field);
  await reachWithKeyboard(field);
  await expectKeyboardEdge(field);
  await reachWithKeyboard(select);
  await expectKeyboardEdge(select);

  await page.keyboard.press("Enter");
  const chosen = page.getByRole("option", { selected: true });
  await expect(chosen).toBeFocused();
  await expectKeyboardEdge(chosen);
  await page.keyboard.press("Escape");
  await expect(select).toBeFocused();

  await page.emulateMedia({ forcedColors: "active" });
  await expect(field).toHaveCSS("outline-style", "none");
  for (const control of [select, field]) {
    await reachWithKeyboard(control);
    await expect(control).toHaveCSS("outline-style", "solid");
    await expect(control, "wider than the border it lies on").toHaveCSS("outline-width", "2px");
  }
  expect(errors).toEqual([]);
});

test("a long list of choices scrolls to its end while the chosen one at its start has the focus", async ({
  page,
  companyId,
}) => {
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 1024, height: 560 });
  await openConfigure(page, presetId(companyId, "contact"));
  await addFromConfigure(page, "Field");
  await page.getByRole("dialog").getByRole("combobox", { name: "Value type", exact: true }).click();
  await expect(page.getByRole("option", { selected: true })).toBeFocused();
  const scrollToEnd = () =>
    page.locator("[data-radix-select-viewport]").evaluate((list) => list.scrollTo(0, list.scrollHeight));
  const arrowDown = page.locator('[data-slot="select-scroll-down-button"]');
  await scrollToEnd();
  // The arrow at the top brings the chosen entry into view once more when it appears, then the lower arrow is back.
  await expect(page.locator('[data-slot="select-scroll-up-button"]')).toBeVisible();
  await expect(arrowDown).toBeVisible();
  await scrollToEnd();
  await expect(arrowDown).toBeHidden();
  await expect(page.getByRole("option").last()).toBeInViewport();
  expect(errors).toEqual([]);
});

test("an open menu shows which entry the arrow keys have reached, the mouse only shades it", async ({
  page,
  companyId,
}) => {
  desktopOnly("A phone has neither arrow keys nor a mouse");
  const errors = collectPageErrors(page);
  await page.goto(companyPath(companyId, "/settings/profile"));
  const entries = (await openMenu(page, "#nav-personal-menu")).getByRole("menuitem");
  const underMouse = entries.filter({ hasText: "Keyboard shortcuts" });
  const next = entries.filter({ hasText: "Documentation" });
  await page.keyboard.press("ArrowDown");
  await expect(entries.first()).toBeFocused();
  await expectKeyboardEdge(entries.first());
  await expectNoMark(underMouse);

  await underMouse.hover();
  await expect(underMouse).toBeFocused();
  await expectNoMark(underMouse);

  await page.emulateMedia({ forcedColors: "active" });
  await page.keyboard.press("ArrowDown");
  await expect(next).toBeFocused();
  const entriesWithLine = () =>
    entries.evaluateAll((all) =>
      all.flatMap((entry) => (getComputedStyle(entry).outlineStyle === "none" ? [] : [entry.textContent])),
    );
  await expect.poll(entriesWithLine).toEqual(["Documentation"]);
  expect(errors).toEqual([]);
});
