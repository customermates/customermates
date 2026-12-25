import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

import type { Browser, BrowserContext, Page } from "@playwright/test";

import { captureNavigationUrl } from "./capture-solutions-options";
import { isPathInside } from "./path-boundary";

import { solutionDataLocaleForUiLocale, type SolutionId } from "@/core/solutions/solution-catalog";
import { MINUTE_MS } from "@/core/utils/date";
import { formattingTagFor, isLocaleCode } from "@/i18n/locale-registry";
import { SYNTHETIC_AVATAR_ORIGIN } from "@/prisma/seeds/avatars";
import { SOLUTION_DEFINITIONS } from "@/prisma/seeds/solutions/definitions";

const READY_TIMEOUT_MS = MINUTE_MS;
const STABLE_SAMPLES = 3;
const STABLE_SAMPLE_INTERVAL_MS = 400;
const NAVIGATION_TIMEOUT_MS = 90_000;
const CAPTURE_ATTEMPTS = 3;
// The overlay of the development server, and the demo's invitation at the foot of the side menu: the live demo that opens
// over a still runs in a frame, where the invitation is not shown.
export const HIDE_CSS = "nextjs-portal, div:has(> [data-demo-signup]) { display: none !important; }";
const PUBLIC_ROOT = join(process.cwd(), "public");
const AVATAR_ROOT = join(PUBLIC_ROOT, "demo", "avatars");

export type CaptureViewport = { deviceScaleFactor: number; height: number; width: number };

export type CaptureLook = { locale: string; theme: "dark" | "light"; timeZone?: string };

// The seeded story keeps office hours in the workspace time zone, so every capture renders in its workspace's zone.
export function workspaceTimeZone(solution: SolutionId, uiLocale: string): string {
  return SOLUTION_DEFINITIONS[solution].story[solutionDataLocaleForUiLocale(uiLocale)].timeZone;
}

export function sha256(buffer: Buffer): string {
  return createHash("sha256").update(new Uint8Array(buffer)).digest("hex");
}

async function waitForStableGeometry(page: Page): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let previous = "";
  let stableSamples = 0;
  while (stableSamples < STABLE_SAMPLES) {
    if (Date.now() > deadline) throw new Error(`${page.url()}: charts kept moving for ${READY_TIMEOUT_MS} ms`);
    await page.waitForTimeout(STABLE_SAMPLE_INTERVAL_MS);
    const current = await page.evaluate(() =>
      Array.from(document.querySelectorAll("main svg path, main svg rect, main svg circle"))
        .map(
          (node) =>
            `${node.getAttribute("d") ?? ""}|${node.getAttribute("height") ?? ""}|${node.getAttribute("r") ?? ""}`,
        )
        .join(";"),
    );
    stableSamples = current === previous ? stableSamples + 1 : 0;
    previous = current;
  }
  await page.mouse.move(0, 0);
}

// A conversation whose mails grow while it opens can stop above its end; the button it then shows leads there.
async function goToTheNewestMessage(page: Page): Promise<void> {
  const button = page.locator('main [data-scroll-return="bottom"]');
  if (!(await button.isVisible())) return;
  await button.click();
  await button.waitFor({ state: "detached", timeout: READY_TIMEOUT_MS });
  await waitForStableGeometry(page);
}

export async function newCaptureContext(
  browser: Browser,
  look: CaptureLook,
  viewport: CaptureViewport,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    colorScheme: look.theme,
    deviceScaleFactor: viewport.deviceScaleFactor,
    locale: isLocaleCode(look.locale) ? formattingTagFor(look.locale) : undefined,
    timezoneId: look.timeZone ?? "Europe/Berlin",
    viewport: { height: viewport.height, width: viewport.width },
  });
  await context.addInitScript((theme) => window.localStorage.setItem("theme", theme), look.theme);
  await context.route(`${SYNTHETIC_AVATAR_ORIGIN}/demo/avatars/**`, async (route) => {
    const file = join(PUBLIC_ROOT, new URL(route.request().url()).pathname);
    if (isPathInside(AVATAR_ROOT, file) && existsSync(file))
      await route.fulfill({ contentType: "image/jpeg", path: file });
    else await route.fulfill({ status: 404 });
  });
  return context;
}

export async function openReadyPage(
  context: BrowserContext,
  baseUrl: string,
  key: string,
  route: string,
  area?: { height: number; width: number },
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(captureNavigationUrl(baseUrl, route), { timeout: NAVIGATION_TIMEOUT_MS, waitUntil: "networkidle" });
  const expected = new URL(route, `${baseUrl}/`).pathname;
  const landed = new URL(page.url()).pathname;
  if (landed !== expected) throw new Error(`${key}: landed on ${landed}, expected ${expected}`);

  await page.addStyleTag({ content: HIDE_CSS });
  await page.waitForFunction(
    (visible) =>
      document.fonts.status === "loaded" &&
      document.querySelector("main") !== null &&
      Array.from(document.querySelectorAll('[aria-busy="true"], .animate-pulse')).every((node) => {
        if (!visible) return false;
        const box = node.getBoundingClientRect();
        return box.left >= visible.width || box.top >= visible.height || box.width === 0 || box.height === 0;
      }),
    area ?? null,
    { timeout: READY_TIMEOUT_MS },
  );
  await waitForStableGeometry(page);
  await goToTheNewestMessage(page);
  return page;
}

// The rule goes with every picture as well: one that was only added to the page is gone after the next navigation.
export function takeStill(
  page: Page,
  clip?: { height: number; width: number; x: number; y: number },
): Promise<Buffer> {
  return page.screenshot({ animations: "disabled", caret: "hide", clip, style: HIDE_CSS, type: "png" });
}

export async function withRetries<T>(key: string, run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= CAPTURE_ATTEMPTS) throw error;
      console.warn(
        `${key}: attempt ${attempt} failed (${error instanceof Error ? error.message.split("\n")[0] : error})`,
      );
    }
  }
}
