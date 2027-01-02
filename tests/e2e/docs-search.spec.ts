import { publicPath, publicUrlPattern } from "./app-paths";
import { expect, test } from "./fixtures";
import { unclearKeyboardMarks } from "./layout-checks";
import { anonymous } from "./view-sharing-helpers";
import { clickHydrated, expectHydrated } from "./workspace-switching";

const INDEX = "/docs/search-index.json";

test("a page and its section are found with the keyboard alone, in the language of the page", async ({
  browser,
}, testInfo) => {
  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith(INDEX)) asked.push(new URL(request.url()).pathname);
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(publicPath("/docs", "de"));
    const field = page.getByRole("searchbox", { name: "Doku durchsuchen" });
    const hits = page.locator("[data-docs-search-hits]");
    await expectHydrated(field);
    await field.focus();
    expect(asked, "nothing is loaded before somebody types").toEqual([]);

    await field.pressSequentially("formular");
    await expect(hits.getByRole("link", { name: /Datensätze/u }).first()).toBeVisible();
    expect(asked).toEqual([publicPath(INDEX, "de")]);
    await expect(page.getByRole("status").filter({ hasText: /Seiten? gefunden/u })).toHaveCount(1);
    const marks = await unclearKeyboardMarks(hits);
    expect(marks.reached).toBeGreaterThan(0);
    expect(marks.unclear).toEqual([]);

    const section = hits.locator('a[href*="/docs/app-records#"]').first();
    const anchor = (await section.getAttribute("href"))?.split("#")[1] ?? "";
    expect(anchor).not.toBe("");
    await section.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(publicUrlPattern(`/docs/app-records#${anchor}$`, "de"));
    await expect(page.locator(`[id="${anchor}"]`)).toBeInViewport();

    await field.fill("zzz");
    await expect(page.getByText("Keine Seite passt zu Ihrer Suche.")).toBeVisible();
    await field.fill("webhooks");
    await expect(hits).toBeVisible();
    await field.press("Enter");
    await expect(page).toHaveURL(publicUrlPattern("/docs/webhooks$", "de"));
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});

test("every heading in the index is a place on its page", async ({ browser }, testInfo) => {
  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    for (const [locale, paths] of [
      ["en", ["/docs", "/docs/mcp", "/docs/app-records", "/docs/changelog"]],
      ["pl", ["/docs/app-records"]],
    ] as const) {
      const response = await page.request.get(publicPath(INDEX, locale));
      expect(response.ok()).toBe(true);
      expect(response.headers()["x-robots-tag"]).toBe("noindex");
      const index = (await response.json()) as { headings?: { anchor: string }[]; path: string }[];
      for (const path of paths) {
        const anchors = (index.find((entry) => entry.path === path)?.headings ?? []).map(({ anchor }) => anchor);
        expect(anchors.length, `${locale} ${path}`).toBeGreaterThan(0);
        await page.goto(publicPath(path, locale));
        const missing = await page.evaluate((ids) => ids.filter((id) => !document.getElementById(id)), anchors);
        expect(missing, `${locale} ${path}`).toEqual([]);
      }
    }
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});

test("the overview of the API is short on a phone, keeps every endpoint in its HTML and finds one", async ({
  browser,
}, testInfo) => {
  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    const column = page.locator("#scroll-container");
    const groups = page.locator("main details[id]");
    const html = await (await page.request.get(publicPath("/docs/openapi"))).text();
    const endpoints = new Set(html.match(/href="\/en\/docs\/openapi\/[^"#]+"/gu));
    expect(endpoints.size).toBeGreaterThan(150);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(publicPath("/docs/openapi"));
    const field = page.getByRole("main").getByRole("searchbox", { name: "Search the API" });
    await expectHydrated(field);
    expect(await groups.evaluateAll((all) => all.filter((group) => (group as HTMLDetailsElement).open).length)).toBe(0);
    expect(await column.evaluate((element) => element.scrollHeight)).toBeLessThan(5000);
    const heads = await groups
      .locator("summary")
      .evaluateAll((all) => all.map((head) => head.getBoundingClientRect().height));
    expect(heads.length).toBeGreaterThan(10);
    expect(Math.min(...heads)).toBeGreaterThanOrEqual(24);

    await field.fill("list roles");
    const hit = page.locator("main [data-docs-search-hits] a").first();
    await expect(hit).toHaveAttribute("href", publicPath("/docs/openapi/listRoles"));
    await expect(groups.first()).toBeHidden();
    const inGroup = await page.locator('main details[id="data-views"] a').count();
    expect(inGroup).toBeGreaterThan(1);
    await field.fill("data views");
    await expect(page.locator("main [data-docs-search-hits] a").filter({ hasText: "· Data views" })).toHaveCount(
      inGroup,
    );
    await field.fill("");
    await expect(groups.first()).toBeVisible();
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});

test("a group of the API opens for an address that names its card, and back leads to the open group", async ({
  browser,
}, testInfo) => {
  const visitor = await anonymous(browser, testInfo);
  try {
    const { page } = visitor;
    const column = page.locator("#scroll-container");
    const card = page.locator('[id="listRoles"]');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(publicPath("/docs/openapi#listRoles"));
    await expect(card).toBeInViewport();
    await clickHydrated(card);
    await expect(page).toHaveURL(publicUrlPattern("/docs/openapi/listRoles$"));
    await page.goBack();
    await expect(card).toBeInViewport();

    await page.goto(publicPath("/docs/openapi"));
    const last = page.locator("main details[id]").last();
    const endpoint = last.locator("a").last();
    await expectHydrated(endpoint);
    await expect(endpoint).toBeHidden();
    await last.locator("summary").click();
    await endpoint.scrollIntoViewIfNeeded();
    const leftAt = await column.evaluate((element) => element.scrollTop);
    await endpoint.click();
    await expect(page).toHaveURL(publicUrlPattern("/docs/openapi/[^#]+$"));

    await page.goBack();
    await expect(endpoint).toBeInViewport();
    await expect.poll(() => column.evaluate((element) => element.scrollTop)).toBeCloseTo(leftAt, 0);
    expect(visitor.errors).toEqual([]);
  } finally {
    await visitor.close();
  }
});
