import { expect, test } from "./fixtures";
import { e2eAppMode } from "./workspace-switching";

const selfHosted = e2eAppMode() === "self-hosted";

function robotsMeta(html: string): string {
  return [...html.matchAll(/<meta\b[^>]*>/gu)]
    .map(([tag]) => tag)
    .filter((tag) => /\bname="robots"/u.test(tag))
    .map((tag) => /\bcontent="([^"]*)"/u.exec(tag)?.[1] ?? "")
    .join(", ");
}

test.describe("search engine indexing per edition", () => {
  test("robots.txt and the sitemap follow the edition", async ({ request }) => {
    const robots = await request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    const robotsText = await robots.text();

    const sitemap = await request.get("/sitemap.xml", { maxRedirects: 0 });

    if (selfHosted) {
      expect(robotsText).toMatch(/Disallow: \/\s*$/mu);
      expect(robotsText).not.toMatch(/^Allow:/mu);
      expect(robotsText).not.toContain("Sitemap:");
      expect(sitemap.status()).toBe(404);
    } else {
      expect(robotsText).toContain("Sitemap:");
      expect(sitemap.status()).toBe(200);
    }
  });

  test("marketing, docs, auth and public token pages carry the edition's robots directive", async ({ request }) => {
    for (const path of ["/en/pricing", "/en/docs", "/en/auth/signin", "/en/f/unknown-form-token"]) {
      const response = await request.get(path);
      expect([200, 404], path).toContain(response.status());
      const directive = robotsMeta(await response.text());

      if (selfHosted) {
        expect(directive, path).toContain("noindex");
        expect(response.headers()["x-robots-tag"], path).toBe("noindex, nofollow");
        if (path === "/en/pricing") expect(directive, path).toContain("nofollow");
      } else {
        expect(response.headers()["x-robots-tag"], path).toBeUndefined();
        if (path === "/en/pricing" || path === "/en/docs") expect(directive, path).not.toContain("noindex");
      }
    }
  });

  test("the root opens the sign-in page on self-hosted and the home page elsewhere", async ({ request }) => {
    const response = await request.get("/en", { maxRedirects: 0 });

    if (selfHosted) {
      expect(response.status()).toBe(307);
      expect(new URL(response.headers().location, "http://localhost").pathname).toBe("/en/auth/signin");
    } else {
      expect(response.status()).toBe(200);
    }

    const pricing = await request.get("/en/pricing", { maxRedirects: 0 });
    expect(pricing.status()).toBe(200);
  });
});
