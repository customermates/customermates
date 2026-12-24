import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { REPO_ROOT } from "./walk";

vi.mock("dotenv/config", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Vercel build safety", () => {
  it("rebuilds a preview database only after a recorded failed migration, over the direct endpoint", () => {
    const script = readFileSync(join(REPO_ROOT, "scripts", "vercel-build.sh"), "utf8");
    const preview = script.lastIndexOf('if [[ "${VERCEL_ENV:-}" == "preview" ]]; then');
    const production = script.lastIndexOf("npx --no-install prisma migrate deploy");
    const guard = script.indexOf(
      'if grep -q "P3009" "$migrate_log" && [[ "${VERCEL_TARGET_ENV:-}" == "preview" && -n "${DIRECT_URL:-}" ]]; then',
    );
    const reset = script.lastIndexOf("npx --no-install prisma migrate reset --force");

    expect(preview).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(preview);
    expect(reset).toBeGreaterThan(guard);
    expect(production).toBeGreaterThan(reset);
    expect(script.slice(reset, production)).toContain("exit 1");
    expect(script.match(/prisma migrate reset --force/g)).toHaveLength(2);
  });

  it("resets the dedicated Demo preview and seeds every preview before building", () => {
    const script = readFileSync(join(REPO_ROOT, "scripts", "vercel-build.sh"), "utf8");
    const demo = script.indexOf(
      '"${VERCEL_ENV:-}" == "preview" && "${VERCEL_TARGET_ENV:-}" == "demo" && "${APP_MODE:-}" == "demo"',
    );
    const reset = script.indexOf("npx --no-install prisma migrate reset --force");
    const demoSeed = script.indexOf("npx --no-install tsx prisma/seed.ts");
    const migrate = script.indexOf("npx --no-install prisma migrate deploy");
    const preview = script.lastIndexOf('[[ "${VERCEL_ENV:-}" == "preview" ]]');
    const previewSeed = script.lastIndexOf("npx --no-install tsx prisma/seed.ts");
    const build = script.indexOf("yarn build");

    expect(demo).toBeGreaterThan(-1);
    expect(reset).toBeGreaterThan(demo);
    expect(demoSeed).toBeGreaterThan(reset);
    expect(preview).toBeGreaterThan(demoSeed);
    expect(migrate).toBeGreaterThan(preview);
    expect(previewSeed).toBeGreaterThan(migrate);
    expect(build).toBeGreaterThan(previewSeed);
    expect(script).not.toMatch(/unipile/i);
  });

  it("resolves a direct migration endpoint before touching any database", () => {
    const script = readFileSync(join(REPO_ROOT, "scripts", "vercel-build.sh"), "utf8");
    // Prisma's migration advisory lock is session-scoped and does not survive a
    // transaction pooler (P1002). DIRECT_URL stays the provider-neutral override;
    // the unpooled fallback is a build-script shim only and must never leak into
    // prisma.config.ts (asserted below).
    const fallback = script.indexOf('export DIRECT_URL="$DATABASE_URL_UNPOOLED"');
    const firstPrisma = script.indexOf("npx --no-install prisma");

    expect(fallback).toBeGreaterThan(-1);
    expect(firstPrisma).toBeGreaterThan(fallback);
  });

  it("fails closed before the destructive Demo reset", () => {
    const script = readFileSync(join(REPO_ROOT, "scripts", "vercel-build.sh"), "utf8");
    const reset = script.indexOf("npx --no-install prisma migrate reset --force");
    const directUrlGuard = script.indexOf('if [[ -z "${DIRECT_URL:-}" ]]; then');

    // The reset drops the schema before it reapplies migrations, and only the reapply
    // step takes the advisory lock - which times out (P1002) over a transaction
    // pooler, stranding an empty database. The direct-endpoint guard must therefore
    // run first; a guard after the reset is worthless.
    expect(directUrlGuard).toBeGreaterThan(-1);
    expect(reset).toBeGreaterThan(directUrlGuard);
  });

  it("deepens Vercel's shallow clone from the repository URL without risking the deployment", () => {
    const script = readFileSync(join(REPO_ROOT, "scripts", "vercel-build.sh"), "utf8");
    const fetches = script
      .replace(/\\\n\s*/g, " ")
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#") && /\bgit\b.*\bfetch\b/.test(line));
    const probe = script.indexOf('shallow="$(git rev-parse --is-shallow-repository');
    const fetch = script.indexOf("GIT_TERMINAL_PROMPT=0 git -c http.lowSpeedLimit=1000");
    const recheck = script.indexOf('"$(git rev-parse --is-shallow-repository 2>/dev/null)" == "false"');
    const warning = script.indexOf("WARNING: could not deepen the Git clone");
    const build = script.indexOf("yarn build");

    // Vercel's clone has no usable remote, so a bare `git fetch --unshallow` exits 0 and deepens
    // nothing. Only an explicit URL deepens it, and only the shallow flag proves that it did.
    expect(fetches).toHaveLength(2);
    expect(script).toContain('repo_url="https://github.com/${VERCEL_GIT_REPO_OWNER}/${VERCEL_GIT_REPO_SLUG}.git"');
    expect(fetches[0]).toContain('"$repo_url"');
    expect(fetches[0]).toContain("--unshallow --filter=blob:none");
    expect(fetches[0]).toMatch(/\|\| true$/u);
    // The content history the lastmod resolver diffs comes in one batched blob fetch after a proven deepen; a failure
    // only warns.
    expect(fetches[1]).toContain("--filter=blob:none --stdin \"$repo_url\"");
    expect(fetches[1]).toMatch(/\|\|$/u);
    expect(script.indexOf("--stdin")).toBeGreaterThan(script.indexOf("Deepened the Git clone"));
    expect(script).toContain("could not fetch the history of content/");
    expect(probe).toBeGreaterThan(-1);
    expect(fetch).toBeGreaterThan(probe);
    expect(recheck).toBeGreaterThan(fetch);
    expect(warning).toBeGreaterThan(recheck);
    expect(build).toBeGreaterThan(warning);
  });

  it("keeps migration connection configuration provider-neutral", () => {
    const prismaConfig = readFileSync(join(REPO_ROOT, "prisma.config.ts"), "utf8");

    expect(prismaConfig).toContain("process.env.DIRECT_URL?.trim() || process.env.DATABASE_URL?.trim()");
    expect(prismaConfig).not.toContain("DATABASE_URL_UNPOOLED");
  });

  it.each([
    ["no address", {}, undefined],
    ["the address of the app", { DATABASE_URL: "postgresql://app" }, { url: "postgresql://app" }],
    [
      "the direct address before the one of the app",
      { DATABASE_URL: "postgresql://app", DIRECT_URL: "postgresql://direct" },
      { url: "postgresql://direct" },
    ],
    ["empty addresses", { DATABASE_URL: " ", DIRECT_URL: "" }, undefined],
  ])("gives Prisma a database only when there is one, so the client is generated without: %s", async (_, set, datasource) => {
    vi.resetModules();
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("DIRECT_URL", undefined);
    for (const [name, value] of Object.entries(set)) vi.stubEnv(name, value);

    const { default: config } = await import("../../prisma.config");

    expect(config.datasource).toEqual(datasource);
  });

  it("uses the same safe build command for every Vercel deployment", () => {
    const packageJson = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
    const vercelJson = JSON.parse(readFileSync(join(REPO_ROOT, "vercel.json"), "utf8"));

    expect(packageJson.scripts["vercel-build"]).toBe("bash scripts/vercel-build.sh");
    expect(packageJson.scripts["vercel-preview-build"]).toBeUndefined();
    expect(vercelJson.buildCommand).toBe("yarn vercel-build");
    expect(vercelJson.git?.deploymentEnabled).toBe(true);
  });

  it("reinstalls every patched package from the registry, so a changed patch never meets an already patched build cache", () => {
    const vercelJson = JSON.parse(readFileSync(join(REPO_ROOT, "vercel.json"), "utf8"));
    const patched = readdirSync(join(REPO_ROOT, "patches"))
      .filter((file) => file.endsWith(".patch"))
      .map((file) => {
        const parts = file.replace(/\.patch$/, "").split("+");
        parts.pop();
        return parts.join("/");
      });
    const [removal, install] = String(vercelJson.installCommand).split(" && ");
    const removed = (removal ?? "").split(" ");

    expect(patched.length).toBeGreaterThan(0);
    expect(install).toBe("yarn install --frozen-lockfile --check-files");
    expect(removed.slice(0, 2)).toEqual(["rm", "-rf"]);
    expect(removed.slice(2).sort()).toEqual(patched.map((name) => `node_modules/${name}`).sort());
  });

  it("pins functions to the region that holds workflow run state", () => {
    const vercelJson = JSON.parse(readFileSync(join(REPO_ROOT, "vercel.json"), "utf8"));
    const backgroundTasks = readFileSync(join(REPO_ROOT, "core/utils/background-task.service.ts"), "utf8");
    const workflowRegion = /VERCEL_WORKFLOW_REGION = "([a-z0-9]+)"/.exec(backgroundTasks)?.[1];

    expect(workflowRegion).toBe("fra1");
    expect(vercelJson.regions).toEqual([workflowRegion]);
  });
});
