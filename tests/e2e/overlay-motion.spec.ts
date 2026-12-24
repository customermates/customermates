import { companyPath } from "./app-paths";
import { collectPageErrors, expect, test } from "./fixtures";

const OVERLAYS = ["modal-sm", "alert-dialog", "sheet-right", "drawer-bottom", "popover", "dropdown", "select"];

test("overlays appear and go at once for people who have switched movement off", async ({ page, companyId }) => {
  const errors = collectPageErrors(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const name of OVERLAYS)
    await test.step(name, async () => {
      await page.goto(companyPath(companyId, `/test/overlays?case=${name}&content=short`));
      const parts = page.locator(
        '[data-slot$="-content"][data-state="open"], [data-slot$="-overlay"][data-state="open"]',
      );
      await expect(parts.last()).toBeVisible();
      const moving = await parts.evaluateAll((elements) =>
        elements.flatMap((element) =>
          ["closed", "open"].flatMap((state) => {
            element.setAttribute("data-state", state);
            const { animationName } = getComputedStyle(element);
            return animationName === "none" ? [] : [`${element.getAttribute("data-slot")}, ${state}: ${animationName}`];
          }),
        ),
      );
      expect(moving).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(parts).toHaveCount(0);
    });
  expect(errors).toEqual([]);
});
