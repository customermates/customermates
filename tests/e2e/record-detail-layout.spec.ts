import { randomUUID } from "node:crypto";
import { companyPath, pagePath } from "./app-paths";
import { test, expect, collectPageErrors } from "./fixtures";
import { openRecordDetails, editFormattedText } from "./record-rows";
import { presetId } from "../../features/records/crm-preset";
import { BrowserDiagnostics } from "./browser-diagnostics";
import { invokesServerAction, serverActionIds } from "./server-actions";
import { chooseTopBarAction } from "./top-bar";
import { e2eAppMode, expectHydrated } from "./workspace-switching";
import { postOk, readModel } from "./api";

for (const theme of ["light", "dark"] as const) {
  test(`German phone layout error stays inside the drawer in ${theme} mode`, async ({
    page,
    database,
    companyId,
    workspace,
  }) => {
    const errors = collectPageErrors(page);
    const typeId = presetId(companyId, "organization");
    const record = await database.query('SELECT id FROM "CrmRecord" WHERE "companyId"=$1 AND "typeId"=$2 LIMIT 1', [
      companyId,
      typeId,
    ]);
    const recordId = record.rows[0]?.id;
    if (!recordId) throw new Error("Seed organization is missing");
    await database.query('UPDATE "User" SET theme=$1,"displayLanguage"=$2 WHERE id=$3', [
      theme,
      "de",
      workspace.userId,
    ]);
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    await page.setViewportSize({ width: 390, height: 1000 });
    await page.goto(companyPath(companyId, "/dashboard", "de"));
    await page.waitForLoadState("networkidle");
    await expectHydrated(page.locator("#sidebar-trigger"));
    await expect(page.locator("#sidebar-trigger")).toHaveAttribute("aria-disabled", "false");
    await page.keyboard.press("Control+k");
    await page.locator("#global-search-input input").fill("Example organization");
    await page.locator(`[role="option"][data-value="${typeId}:${recordId}"]`).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Example organization");
    const ids = serverActionIds("app/[locale]/(protected)/w/[workspace]/records/actions.ts", "saveRecordDetailLayoutAction");
    let fail = true;
    await page.route("**/*", async (route) => {
      if (fail && invokesServerAction(route.request(), ids)) {
        const pathname = new URL(route.request().url()).pathname;
        BrowserDiagnostics.ofPage(page).expect({
          kind: "console",
          text: /^Failed to load resource:.*ERR_FAILED/,
          source: (url) => url.pathname === pathname,
          page,
        });
        await route.abort("failed");
      } else await route.fallback();
    });
    await drawer.getByRole("button", { name: "Anpassen", exact: true }).click();
    await drawer
      .getByRole("button", {
        name: "Notes an die Übersicht anheften",
        exact: true,
      })
      .click();
    const alert = drawer.getByRole("alert").filter({
      hasText: "Layoutänderungen konnten nicht gespeichert werden.",
    });
    await expect(alert).toBeVisible();
    const [alertBox, drawerBox] = await Promise.all([alert.boundingBox(), drawer.boundingBox()]);
    if (!alertBox || !drawerBox) throw new Error("Layout error geometry is missing");
    expect(alertBox.x).toBeGreaterThanOrEqual(drawerBox.x - 1);
    expect(alertBox.x + alertBox.width).toBeLessThanOrEqual(drawerBox.x + drawerBox.width + 1);
    fail = false;
    await alert.getByRole("button", { name: "Erneut versuchen", exact: true }).click();
    await expect(alert).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("persists personal detail pins, visibility and keyboard order without losing the record draft", async ({
  page,
  database,
  companyId,
}, testInfo) => {
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  const typeId = presetId(companyId, "organization");
  const nameId = presetId(companyId, "organization.name");
  await page.goto(companyPath(companyId, `/records/${typeId}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog", {
    name: "Organization",
    exact: true,
  });
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill("Layout company");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await openRecordDetails(page, "Layout company");
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill("Draft stays here");
  await expect(
    drawer.getByRole("button", {
      name: /^(Pin|Unpin) .* (to|from) the overview$/,
    }),
  ).toHaveCount(0);
  await drawer.getByRole("button", { name: "Customize", exact: true }).click();
  const notesFieldId = presetId(companyId, "organization.notes");
  await expect(drawer.getByRole("button", { name: "Pin Name to the overview", exact: true })).toHaveCount(0);
  await drawer.getByRole("button", { name: "Pin Notes to the overview", exact: true }).click();
  await expect(drawer.locator(`[data-chip-column="${notesFieldId}"]`)).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Edit field Notes", exact: true })).toHaveAttribute(
    "href",
    new RegExp(`/configure\\?typeId=${typeId}&tab=fields&focus=field%3A${notesFieldId}$`),
  );
  await expect(drawer.getByRole("link", { name: "Edit field Updated at", exact: true })).toHaveCount(0);
  await drawer.getByRole("button", { name: "Hide Updated at from details", exact: true }).click();
  const drag = drawer.getByRole("button", {
    name: "Drag to reorder: Created at",
    exact: true,
  });
  await drag.focus();
  await page.keyboard.press("Space");
  await expect(drag).toHaveAttribute("aria-pressed", "true");
  await expect(drawer.locator('[role="status"][aria-live="assertive"]')).toContainText("Created at");
  await drag.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await page.keyboard.press("ArrowUp");
  await expect(drawer.locator('[role="status"][aria-live="assertive"]')).toContainText(
    /Created at is now at place \d+ of \d+\./,
  );
  await page.keyboard.press("Space");
  await expect(drag).not.toHaveAttribute("aria-pressed", "true");
  const readLayout = async () => {
    const result = await database.query('SELECT "detailOptions" FROM "P13n" WHERE "companyId"=$1 AND "p13nId"=$2', [
      companyId,
      `record-detail:${typeId}`,
    ]);
    return result.rows[0]?.detailOptions;
  };
  await expect.poll(readLayout).toMatchObject({
    starredFieldIds: [notesFieldId],
    hiddenFieldIds: ["system:updatedAt"],
    fieldOrder: expect.any(Array),
  });
  await expect
    .poll(async () => {
      const persisted = await readLayout();
      return (
        persisted?.fieldOrder?.indexOf("system:createdAt") >= 0 &&
        persisted.fieldOrder.indexOf("system:createdAt") < persisted.fieldOrder.indexOf("system:assignedTo")
      );
    })
    .toBe(true);
  await drawer.getByRole("button", { name: "Done", exact: true }).click();
  await expect(drawer.locator('[data-sortable-field="system:updatedAt"]')).not.toBeVisible();
  await expect(drawer.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Draft stays here");
  const source = await database.query(
    'SELECT "textValue" FROM "RecordValue" WHERE "companyId"=$1 AND "fieldId"=$2 ORDER BY "textValue"',
    [companyId, nameId],
  );
  expect(source.rows).toEqual([{ textValue: "Example organization" }, { textValue: "Layout company" }]);
  if (e2eAppMode() === "self-hosted") {
    await expect(drawer.getByRole("button", { name: "Ask Mate", exact: true })).toHaveCount(0);
  } else {
    await drawer.getByRole("button", { name: "Ask Mate", exact: true }).click();
    await expect(drawer.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Draft stays here");
    await page.getByTestId("agent-panel").getByRole("button", { name: "Close", exact: true }).click();
  }
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await page.reload();
  await openRecordDetails(page, "Draft stays here");
  await expect(drawer.locator(`[data-chip-column="${notesFieldId}"]`)).toBeVisible();
  await expect(drawer.locator('[data-sortable-field="system:updatedAt"]')).not.toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("personal-record-details.png"),
    fullPage: true,
    animations: "disabled",
  });
  await drawer.getByRole("link", { name: "Open page", exact: true }).click();
  const main = page.getByRole("main");
  await expect(main.locator(`[data-chip-column="${notesFieldId}"]`)).toBeVisible();
  await expect(page.locator("header")).toContainText("Draft stays here");
  if (testInfo.project.name !== "mobile") {
    await page.setViewportSize({ width: 1720, height: 1000 });
    await expect(main.locator("[data-detail-panel-switcher]")).not.toBeVisible();
    await expect(main.getByRole("region", { name: "Overview", exact: true })).toBeVisible();
    await expect(main.getByRole("region", { name: "Activities", exact: true })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("record-detail-desktop.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 980, height: 850 });
  }
  await expect(main.getByRole("tab", { name: "Notes", exact: true })).toHaveCount(0);
  await editFormattedText(main, "Notes");
  await main.getByRole("textbox", { name: "Notes", exact: true }).fill("A note from the full-page editor");
  await expect(main.getByRole("textbox", { name: "Name", exact: false })).toHaveValue("Draft stays here");
  await expect(
    page.locator("[data-record-page-actions]").getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
  const pageBar = main.locator("[data-slot='unsaved-changes-bar']");
  await expect(pageBar).toContainText("Unsaved changes");
  await pageBar.getByRole("button", { name: "Save", exact: true }).click();
  await expect(pageBar).toHaveCount(0);
  const notesId = presetId(companyId, "organization.notes");
  await expect
    .poll(async () => {
      const notes = await database.query(
        'SELECT "jsonValue" FROM "RecordValue" WHERE "companyId"=$1 AND "fieldId"=$2',
        [companyId, notesId],
      );
      return JSON.stringify(notes.rows);
    })
    .toContain("A note from the full-page editor");
  await chooseTopBarAction(page, "Customize");
  await page
    .locator("[data-record-page-actions]")
    .getByRole("button", { name: "Reset to default", exact: true })
    .click();
  await expect.poll(readLayout).toBeNull();
  await expect(main.locator("[data-chip-column]")).toHaveCount(0);
  await page.locator("[data-record-page-actions]").getByRole("button", { name: "Done", exact: true }).click();
  await expect(main.locator('[data-sortable-field="system:updatedAt"]')).toBeVisible();
  const api = await page.request.post("/api/v1/records/detail-layout/save", {
    data: {
      typeId,
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      layout: {
        pinnedFields: ["system:createdAt"],
        hiddenFields: [notesFieldId],
        fieldOrder: [],
      },
    },
  });
  expect(api.status()).toBe(200);
  await page.reload();
  await expect(main.locator('[data-chip-column="system:createdAt"]')).toBeVisible();
  await expect(main.locator(`[data-sortable-field="${notesFieldId}"]`)).not.toBeVisible();
  await expect(main.getByRole("heading").getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
  await page.locator("header").getByRole("link", { name: "Organizations", exact: true }).click();
  await page.locator("#records-add").click();
  await expect(drawer.getByRole("textbox", { name: "Name", exact: false })).toBeVisible();
  await drawer.getByRole("textbox", { name: "Name", exact: false }).fill("Visible required input");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  const records = await database.query(
    'SELECT "textValue" FROM "RecordValue" WHERE "companyId"=$1 AND "fieldId"=$2 ORDER BY "textValue"',
    [companyId, nameId],
  );
  expect(records.rows).toEqual([
    { textValue: "Draft stays here" },
    { textValue: "Example organization" },
    { textValue: "Visible required input" },
  ]);
  expect(errors).toEqual([]);
});

test("shows pinned fields as a chip row under the title that pins, edits the draft and unpins", async ({
  page,
  companyId,
}) => {
  test.setTimeout(180000);
  const firstName = `Chip row ${randomUUID().slice(0, 6)}`;
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog", { name: "Contact", exact: true });
  await drawer.getByRole("textbox", { name: "First name", exact: false }).fill(firstName);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await openRecordDetails(page, firstName);

  await expect(drawer.locator("[data-entity-detail-summary], [data-summary-cell]")).toHaveCount(0);
  await drawer.getByRole("button", { name: "Pin or unpin fields", exact: true }).click();
  const ids = serverActionIds(
    "app/[locale]/(protected)/w/[workspace]/records/actions.ts",
    "saveRecordDetailLayoutAction",
  );
  const pinSaved = page.waitForResponse((response) => invokesServerAction(response.request(), ids));
  await page.getByRole("menuitemcheckbox", { name: "Last name", exact: true }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Last name", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Escape");
  const placeholder = drawer.locator("[data-record-chip-row] [data-chip-column]").filter({ hasText: "Last name" });
  await expect(placeholder.locator("[data-placeholder-chip]")).toBeVisible();
  const lastNameId = await placeholder.getAttribute("data-chip-column");
  const lastName = drawer.locator(`[data-record-chip-row] [data-chip-column="${lastNameId}"]`);

  await lastName.getByRole("button", { name: "Edit Last name", exact: true }).click();
  const editor = page.locator('[data-slot="popover-content"][data-state="open"]');
  await expect(editor).toContainText("Last name");
  await expect(editor.locator("textarea")).toHaveCount(1);
  await editor.locator("textarea").fill("Pinned");
  await page.keyboard.press("Escape");
  await expect(lastName.locator("[data-placeholder-chip]")).toHaveCount(0);
  await expect(lastName).toContainText("Pinned");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();

  await pinSaved;
  await page.reload();
  await openRecordDetails(page, `${firstName} Pinned`);
  await expect(lastName).toContainText("Pinned");
  await lastName.getByRole("button", { name: "Edit Last name", exact: true }).click();
  await expect(editor).toContainText("Last name");
  await expect(
    editor.getByRole("button", {
      name: "Unpin Last name from the overview",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await drawer.getByRole("button", { name: "Pin or unpin fields", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Last name", exact: true }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Last name", exact: true })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await page.keyboard.press("Escape");
  await expect(lastName).toHaveCount(0);
});

test("closes pinned single-select editors after picking without saving the drawer and keeps multi-select open", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const typeId = presetId(companyId, "organization");
  const stageId = randomUUID();
  const tagsId = randomUUID();
  const memberId = randomUUID();
  const dateId = randomUUID();
  const model = await readModel(database, companyId);
  await postOk(page, "/api/v1/model/apply", {
    expectedRevision: model.revision,
    idempotencyKey: randomUUID(),
    operations: [
      { id: stageId, label: "Pinned stage", valueType: "select", multiple: false },
      { id: tagsId, label: "Pinned tags", valueType: "select", multiple: true },
      { id: memberId, label: "Pinned reviewer", valueType: "member", multiple: false },
      { id: dateId, label: "Pinned date", valueType: "date", multiple: false },
    ].map((definition, index) => ({
      operation: "putField",
      field: {
        ...definition,
        typeId,
        required: false,
        behavior: { kind: "input" },
        position: 100 + index,
        options: definition.valueType === "select"
          ? [
              { id: "alpha", label: "Alpha", color: null, attributes: [] },
              { id: "beta", label: "Beta", color: null, attributes: [] },
            ]
          : [],
      },
    })),
  });
  const current = await readModel(database, companyId);
  const created = await postOk(page, "/api/v1/records/mutate", {
    expectedRevision: current.revision,
    idempotencyKey: randomUUID(),
    mutation: {
      action: "create",
      typeId,
      fields: [
        {
          fieldId: presetId(companyId, "organization.name"),
          value: { kind: "text", value: "Pinned selection organization" },
        },
        { fieldId: stageId, value: { kind: "select", value: "alpha" } },
        { fieldId: memberId, value: { kind: "member", value: workspace.userId } },
        { fieldId: dateId, value: { kind: "date", value: "2026-10-21" } },
      ],
    },
  });
  const recordId = created.refs[0].recordId as string;
  const savedStage = async () =>
    (
      await database.query(
        'SELECT "textValue" FROM "RecordValue" WHERE "companyId"=$1 AND "recordId"=$2 AND "fieldId"=$3',
        [companyId, recordId, stageId],
      )
    ).rows[0]?.textValue;
  const savedDate = async () =>
    (await database.query(
      'SELECT "lexicalValue" FROM "RecordValue" WHERE "companyId"=$1 AND "recordId"=$2 AND "fieldId"=$3',
      [companyId, recordId, dateId],
    )).rows[0]?.lexicalValue;
  await page.goto(pagePath(page, `/records/${typeId}`));
  await openRecordDetails(page, "Pinned selection organization");
  const drawer = page.getByRole("dialog", {
    name: "Organization",
    exact: true,
  });
  await drawer
    .getByRole("button", { name: "Pin or unpin fields", exact: true })
    .click();
  for (const label of ["Pinned stage", "Pinned tags", "Pinned reviewer", "Pinned date"]) {
    const item = page.getByRole("menuitemcheckbox", {
      name: label,
      exact: true,
    });
    await item.click();
    await expect(item).toHaveAttribute("aria-checked", "true");
  }
  await page.keyboard.press("Escape");
  const stage = drawer.getByRole("button", {
    name: "Edit Pinned stage",
    exact: true,
  });
  const editor = page
    .locator('[data-slot="popover-content"][data-state="open"]')
    .filter({ hasText: "Pinned stage" });
  await stage.click();
  await editor.getByRole("option", { name: "Beta", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(stage).toBeFocused();
  await expect(stage).toContainText("Beta");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("Unsaved changes");
  expect(await savedStage()).toBe("alpha");

  for (const key of ["Enter", "Escape"]) {
    await stage.click();
    await expect(editor.getByRole("option", { name: "Beta", exact: true })).toBeVisible();
    await editor.getByRole("combobox").fill("Beta");
    await page.keyboard.press(key);
    await expect(editor).not.toBeVisible();
    await expect(stage).toBeFocused();
    await expect(drawer).toBeVisible();
  }

  const member = drawer.getByRole("button", { name: "Edit Pinned reviewer", exact: true });
  await member.click();
  const memberEditor = page.locator('[data-slot="popover-content"][data-state="open"]').filter({ hasText: "Pinned reviewer" });
  await memberEditor.getByRole("combobox").click();
  await page.getByRole("option").filter({ hasText: "Browser Administrator" }).click();
  await expect(memberEditor).not.toBeVisible();
  await expect(member).toBeFocused();
  await expect(drawer).toBeVisible();
  const date = drawer.getByRole("button", { name: "Edit Pinned date", exact: true });
  await date.click();
  const dateEditor = page.locator('[data-slot="popover-content"][data-state="open"]').filter({ hasText: "Pinned date" });
  await dateEditor.locator('button[data-day="2026-10-22"]').click();
  await expect(dateEditor).not.toBeVisible();
  await expect(date).toBeFocused();
  await expect(drawer).toBeVisible();
  expect(await savedDate()).toBe("2026-10-21");

  await drawer
    .getByRole("button", { name: "Edit Pinned tags", exact: true })
    .click();
  const tagsEditor = page
    .locator('[data-slot="popover-content"][data-state="open"]')
    .filter({ hasText: "Pinned tags" });
  await tagsEditor.getByRole("combobox").click();
  for (const label of ["Alpha", "Beta"]) {
    const option = page.getByRole("option", { name: label, exact: true });
    await option.click();
    await expect(option).toHaveAttribute("aria-selected", "true");
    await expect(tagsEditor).toBeVisible();
  }
  await expect(tagsEditor.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tagsEditor).not.toBeVisible();
  expect(await savedStage()).toBe("alpha");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  expect(await savedStage()).toBe("beta");
  expect(await savedDate()).toBe("2026-10-22");
  const savedTags = await database.query(
    'SELECT "textListValue" FROM "RecordValue" WHERE "companyId"=$1 AND "recordId"=$2 AND "fieldId"=$3',
    [companyId, recordId, tagsId],
  );
  expect(savedTags.rows[0]?.textListValue).toEqual(["alpha", "beta"]);
  await page.reload();
  await openRecordDetails(page, "Pinned selection organization");
  await expect(stage).toContainText("Beta");
  const tags = drawer.getByRole("button", {
    name: "Edit Pinned tags",
    exact: true,
  });
  await expect(tags).toContainText("Alpha");
  await expect(tags).toContainText("Beta");
  await stage.click();
  await editor.getByRole("combobox").click();
  await page.getByRole("option", { name: "Alpha", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(stage).toContainText("Alpha");
  await drawer.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(drawer).toBeVisible();
  await expect(stage).toContainText("Beta");
  await expect(drawer).not.toContainText("Unsaved changes");
  expect(await savedStage()).toBe("beta");
  expect(errors).toEqual([]);
});

test("edits header links with the card picker, keeps contact values outside edit targets, fills placeholders", async ({
  page,
  companyId,
}) => {
  test.setTimeout(180000);
  const errors = collectPageErrors(page);
  const suffix = randomUUID().slice(0, 6);
  const organization = `Picker org ${suffix}`;
  const firstName = `Picker ${suffix}`;
  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "organization")}`));
  await page.locator("#records-add").click();
  const organizationDrawer = page.getByRole("dialog", {
    name: "Organization",
    exact: true,
  });
  await organizationDrawer.getByRole("textbox", { name: "Name", exact: false }).fill(organization);
  await organizationDrawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(organizationDrawer).not.toBeVisible();

  await page.goto(companyPath(companyId, `/records/${presetId(companyId, "contact")}`));
  await page.locator("#records-add").click();
  const drawer = page.getByRole("dialog", { name: "Contact", exact: true });
  await drawer.getByRole("textbox", { name: "First name", exact: false }).fill(firstName);
  await drawer.getByRole("textbox", { name: "Avatar", exact: false }).fill("https://example.test/avatar.png");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await openRecordDetails(page, firstName);

  for (const field of ["Organizations", "Avatar", "Contact details"]) {
    await drawer.getByRole("button", { name: "Pin or unpin fields", exact: true }).click();
    await page.getByRole("menuitemcheckbox", { name: field, exact: true }).click();
    await page.keyboard.press("Escape");
  }
  const chips = drawer.locator("[data-record-chip-row]");
  await expect(chips.getByRole("group", { name: "Organizations", exact: true })).toBeVisible();
  await expect(chips.getByRole("group", { name: "Avatar", exact: true })).toBeVisible();

  const avatar = chips.getByRole("group", { name: "Avatar", exact: true });
  await expect(avatar.getByRole("link")).toBeVisible();
  await expect(avatar.locator("button a, a button")).toHaveCount(0);
  const editAvatar = avatar.getByRole("button", { name: "Edit Avatar", exact: true });
  await editAvatar.focus();
  await expect(editAvatar).toHaveText("Edit");
  await editAvatar.press("Enter");
  const pictureEditor = page.locator('[data-slot="popover-content"][data-state="open"]');
  await expect(pictureEditor.getByRole("textbox", { name: "Avatar", exact: true })).toHaveValue("https://example.test/avatar.png");
  await page.keyboard.press("Escape");
  await expect(avatar.getByRole("link")).toBeVisible();

  const organizations = chips.getByRole("group", {
    name: "Organizations",
    exact: true,
  });
  await expect(organizations.locator("[data-placeholder-chip]")).toBeVisible();
  await organizations.getByRole("button", { name: "Edit Organizations", exact: true }).click();
  const picker = page.locator('[data-slot="popover-content"][data-state="open"]');
  await expect(picker.locator("[data-relationship-field]")).toHaveCount(0);
  await picker.getByRole("combobox", { name: "Organizations", exact: true }).fill(organization);
  await picker.getByRole("option", { name: organization, exact: true }).click();
  await expect(organizations).toContainText(organization);
  await organizations.getByRole("button", { name: "Edit Organizations", exact: true }).click();
  await expect(picker.getByRole("option", { name: `Open ${organization}`, exact: true })).toBeVisible();
  await expect(
    picker.getByRole("option", {
      name: "Unpin Organizations from the overview",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  const channels = chips.getByRole("group", { name: "Contact details", exact: true });
  await expect(channels.locator("[data-placeholder-chip]")).toBeVisible();
  await channels.getByRole("button", { name: "Edit Contact details", exact: true }).click();
  await expect(
    picker.getByRole("button", {
      name: "Unpin Contact details from the overview",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).not.toBeVisible();
  await page.reload();
  await openRecordDetails(page, firstName);
  await expect(organizations).toContainText(organization);
  await drawer.getByRole("button", { name: "Pin or unpin fields", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Avatar", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(avatar).toHaveCount(0);
  expect(errors).toEqual([]);
});
