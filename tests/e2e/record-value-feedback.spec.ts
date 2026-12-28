import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { presetId } from "../../features/records/crm-preset";
import { companyPath } from "./app-paths";
import { addFromConfigure, openConfigure, saveDrawer } from "./configure";
import { test, expect, desktopOnly } from "./fixtures";
import { recordWindow } from "./record-rows";

async function openOrganizationWithFeedbackFields(page: Page, companyId: string) {
  const typeId = presetId(companyId, "organization");
  const suffix = randomUUID().slice(0, 6);
  const labels = {
    suffix,
    reference: `Reference ${suffix}`,
    site: `Site ${suffix}`,
    active: `Active ${suffix}`,
    name: `Feedback ${suffix}`,
  };

  await openConfigure(page, typeId);
  for (const [label, type] of [
    [labels.reference, "Text"],
    [labels.site, "Web address"],
    [labels.active, "Yes or no"],
  ] as const) {
    await addFromConfigure(page, "Field");
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("textbox", { name: "Name", exact: false }).fill(label);
    await drawer.getByRole("combobox", { name: "Value type", exact: true }).click();
    await page.getByRole("option", { name: type, exact: true }).click();
    await saveDrawer(page);
  }

  await page.goto(companyPath(companyId, `/records/${typeId}?viewMode=table`));
  const recordDrawer = recordWindow(page);
  await page.locator("#records-add").click();
  await recordDrawer.getByRole("textbox", { name: "Name", exact: false }).fill(labels.name);
  const site = recordDrawer.getByRole("textbox", { name: labels.site, exact: true });
  const reference = recordDrawer.getByRole("textbox", { name: labels.reference, exact: true });
  return { labels, recordDrawer, site, reference };
}

test("marks invalid values on their field and keeps valid ones", async ({ page, companyId }) => {
  test.setTimeout(300000);
  const { labels, recordDrawer, site, reference } = await openOrganizationWithFeedbackFields(page, companyId);

  await site.fill("not a url");
  await reference.fill(`REF-${labels.suffix}`);
  await recordDrawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(site).toHaveAttribute("aria-invalid", "true");
  await expect(recordDrawer.getByText("Enter a valid URL.", { exact: true })).toBeVisible();
  await expect(reference).not.toHaveAttribute("aria-invalid", "true");

  await site.fill(`https://example.test/${labels.suffix}`);
  await recordDrawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(recordDrawer).not.toBeVisible();
});

test("keeps table switches compact", async ({ page, companyId }) => {
  desktopOnly("Phone rows have no table cells to measure");
  test.setTimeout(300000);
  const { labels, recordDrawer, site, reference } = await openOrganizationWithFeedbackFields(page, companyId);

  await site.fill(`https://example.test/${labels.suffix}`);
  await reference.fill(`REF-${labels.suffix}`);
  await recordDrawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(recordDrawer).not.toBeVisible();

  const row = page.getByRole("row").filter({ hasText: labels.name });
  await expect(row).toContainText(`REF-${labels.suffix}`);
  const toggle = row.getByRole("switch", { name: `Edit ${labels.active}`, exact: true });
  await toggle.scrollIntoViewIfNeeded();
  const before = await toggle.boundingBox();
  if (!before) throw new Error("The yes or no switch is not rendered");
  expect(before.width).toBeLessThanOrEqual(32);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  const thumb = toggle.locator('[data-slot="switch-thumb"]');
  await expect
    .poll(async () => {
      const [track, knob] = await Promise.all([toggle.boundingBox(), thumb.boundingBox()]);
      return track && knob ? Math.round(track.x + track.width - (knob.x + knob.width)) : null;
    })
    .toBeLessThanOrEqual(2);
});
