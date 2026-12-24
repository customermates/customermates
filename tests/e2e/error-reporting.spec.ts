import { randomUUID } from "node:crypto";

import { test, expect } from "./fixtures";
import { companyPath, companyUrlPattern } from "./app-paths";
import { holdLateScripts, leaveOnASlowLine } from "./slow-line";

test("a browser rejection reaches the error endpoint scrubbed and without client-supplied tenant", async ({
  page,
  companyId,
  diagnostics,
}) => {
  const marker = `synthetic-rejection-${randomUUID().replace(/-/g, "").replace(/\d/g, (digit) => "ghijklmnop"[Number(digit)])}`;
  const secret = "fixture-private-value";
  await page.goto(companyPath(companyId, "/settings/profile"));
  await page.waitForLoadState("networkidle");
  diagnostics.expect({ kind: "pageerror", text: new RegExp(marker), page });
  const received = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/observability/errors");
  await page.evaluate(({ marker, secret }) => { void Promise.reject(new Error(`${marker} token=${secret}`)); }, { marker, secret });
  const response = await received;
  expect(response.status()).toBe(202);
  const outgoing = response.request().postDataJSON();
  expect(outgoing.message).toContain(marker);
  expect(outgoing.message).not.toContain(secret);
  expect(outgoing).not.toHaveProperty("tenant");
});

test("another address on a slow line, with scripts still on their way, shows no error page in between", async ({
  page,
  companyId,
}) => {
  const dashboard = companyPath(companyId, "/dashboard");
  const heldScripts = await holdLateScripts(page, dashboard);
  await page.goto(dashboard, { waitUntil: "domcontentloaded" });
  await expect.poll(() => heldScripts.length).toBeGreaterThan(0);
  const expectOldPageStayed = await leaveOnASlowLine(page);
  await page.evaluate((address) => window.location.assign(address), companyPath(companyId, "/settings/profile"));
  await expect(page).toHaveURL(companyUrlPattern(companyId, "/settings/profile$"));
  await expectOldPageStayed();
});
