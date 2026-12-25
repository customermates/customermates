import { createRequire } from "node:module";
import { join, posix } from "node:path";

import { describe, expect, it } from "vitest";

import { serverGraph } from "./client-graph";
import { REPO_ROOT, readSourceText as source } from "./walk";

// The runner stage of the Dockerfile copies source files one by one. `next start` transpiles
// next.config.ts and requires its local imports from that source, and `prisma migrate deploy` does
// the same with prisma.config.ts, so a local module the runner stage misses fails with
// MODULE_NOT_FOUND on every start and the container crash-loops before the app answers.
const RUNTIME_ENTRIES = ["next.config.ts", "prisma.config.ts"];

// Plugins such as next-intl check at config load that the paths handed to them exist.
function referencedPaths(text: string): string[] {
  return [...text.matchAll(/["'](\.\/[^"']+\.(?:ts|tsx|js|mjs|json))["']/g)].map(([, path]) => posix.normalize(path));
}

// Every repository file the entries load from source when the image starts.
function runtimeFiles(): string[] {
  const { files } = serverGraph(RUNTIME_ENTRIES);
  return [...new Set([...files, ...referencedPaths(source("next.config.ts"))])].sort();
}

function runnerStage(dockerfile: string): string {
  const [, stage = ""] = dockerfile.split(/^FROM\s+\S+\s+AS\s+runner\s*$/imu);
  return stage.split(/^FROM\s/imu)[0];
}

function runnerCopies(stage: string): string[] {
  return [...stage.matchAll(/^COPY\s+--from=builder\s+(?:--chown=\S+\s+)?\/app\/\S+\s+\.\/(\S+)\s*$/gmu)].map((match) =>
    match[1].replace(/\/$/u, ""),
  );
}

describe("Docker runner stage", () => {
  const stage = runnerStage(source("Dockerfile"));

  it("copies every local module next.config.ts and prisma.config.ts load when the image starts", () => {
    const copies = runnerCopies(stage);
    const files = runtimeFiles();
    const missing = files.filter((path) => !copies.some((copy) => path === copy || path.startsWith(copy + "/")));

    expect(files.length).toBeGreaterThan(RUNTIME_ENTRIES.length);
    expect(missing).toEqual([]);
  });

  // The Community image must start as self-hosted on its own. A compose file downloaded before APP_MODE existed passes
  // no mode, and without this default the updated container failed at start after migrating the database.
  it("starts as self-hosted when the environment sets no APP_MODE", () => {
    expect(stage).toMatch(/^ENV\s+APP_MODE=self-hosted\s*$/mu);
  });

  it("runs the app as the unprivileged node user, after everything it needs is in place", () => {
    const lines = stage.split("\n").map((line) => line.trim());
    const user = lines.findIndex((line) => /^USER\s+node$/u.test(line));
    const lastSetup = lines.reduce((last, line, index) => (/^(COPY|RUN)\s/u.test(line) ? index : last), -1);
    const command = lines.findIndex((line) => /^CMD\s/u.test(line));

    expect(user).toBeGreaterThan(lastSetup);
    expect(command).toBeGreaterThan(user);
    expect(stage).not.toMatch(/^USER\s+(root|0)\s*$/mu);
  });

  // An image built from a checkout with umask 077 copied prisma.config.ts and the other files as root-owned 0600, and
  // the container restarted forever with EACCES before the first migration.
  it("makes the build context readable for the node user before the runner copies it", () => {
    const [, builder = ""] = source("Dockerfile").split(/^FROM\s+\S+\s+AS\s+builder\s*$/imu);
    const lines = builder
      .split(/^FROM\s/imu)[0]
      .split("\n")
      .map((line) => line.trim());
    const context = lines.findIndex((line) => /^COPY\s+\.\s+\.$/u.test(line));
    const readable = lines.findIndex((line) =>
      /^RUN\s+find\s+\/app\s+-path\s+\/app\/node_modules\s+-prune\s+-o\s+-exec\s+chmod\s+a\+rX\s+\{\}\s+\+$/u.test(
        line,
      ),
    );

    expect(context).toBeGreaterThanOrEqual(0);
    expect(readable).toBeGreaterThan(context);
  });

  it("leaves the preview tool for the email templates out of the image", () => {
    const [, builder = ""] = source("Dockerfile").split(/^FROM\s+\S+\s+AS\s+builder\s*$/imu);
    const lines = builder.split(/^FROM\s/imu)[0].split("\n");
    const build = lines.indexOf("RUN yarn build");
    const removal = lines.indexOf("RUN rm -rf node_modules/@react-email/preview-server node_modules/react-email");
    const { dependencies } = JSON.parse(source("package.json")) as { dependencies: Record<string, string> };

    expect(build).toBeGreaterThanOrEqual(0);
    expect(removal).toBeGreaterThan(build);
    expect(Object.keys(dependencies)).not.toContain("react-email");
    expect(Object.keys(dependencies)).not.toContain("@react-email/preview-server");
  });

  it("lets the node user write what the app writes at run time", () => {
    expect(stage).toMatch(/^COPY\s+--from=builder\s+--chown=node:node\s+\/app\/\.next\s+\.\/\.next\s*$/mu);
    expect(stage).toMatch(/^RUN\s+chown\s+node:node\s+\/app\s*$/mu);
  });

  // Without a heap setting Node sizes its heap from the host, so a burst of background work in a container with a
  // memory limit ended in the container being killed instead of work failing inside the heap.
  it("sizes the heap from NODE_HEAP_MB or the container's memory limit", () => {
    const command = /^CMD\s+\[(.+)\]\s*$/mu.exec(stage.slice(stage.lastIndexOf("\nCMD ")))?.[1] ?? "";

    expect(command).toContain("/sys/fs/cgroup/memory.max");
    expect(command).toContain("NODE_HEAP_MB");
    expect(command).toContain("--max-old-space-size=$NODE_HEAP_MB");
    expect(command).toContain("npx prisma migrate deploy && yarn workflow:setup && exec yarn start");
  });

  // Self-hosted has no Vercel Cron: without a caller, date automations, digest emails and Trash cleanup never ran.
  it("starts the scheduler next to the app unless the operator turns it off", () => {
    const command = /^CMD\s+\[(.+)\]\s*$/mu.exec(stage.slice(stage.lastIndexOf("\nCMD ")))?.[1] ?? "";

    expect(stage).toMatch(
      /^COPY\s+--from=builder\s+\/app\/scripts\/self-hosted-scheduler\.mjs\s+\.\/scripts\/self-hosted-scheduler\.mjs\s*$/mu,
    );
    expect(command).toContain(
      'case \\"${SELF_HOSTED_SCHEDULER:-on}\\" in off|OFF|Off|false|FALSE|False|0) node scripts/self-hosted-scheduler.mjs --ready-lines-only & ;; *) if',
    );
    expect(command).toContain("randomBytes(32)");
    expect(command).toContain("export CRON_SECRET; fi; node scripts/self-hosted-scheduler.mjs & ;; esac;");
    expect(command.indexOf("self-hosted-scheduler.mjs &")).toBeLessThan(command.indexOf("exec yarn start"));
  });

  // A pull request builds and probes the image only when it changes one of the listed paths.
  it("builds the image on a pull request that changes a script the image runs", () => {
    const [triggers] = source(".github/workflows/docker-publish.yml").split("\njobs:\n");
    const scripts = [...stage.matchAll(/^COPY\s+--from=builder\s+\/app\/(scripts\/\S+)/gmu)].map(([, path]) => path);

    expect(scripts).not.toHaveLength(0);
    for (const script of scripts) expect(triggers).toContain(`\n      - ${script}\n`);
  });

  it("reports its health from the public OpenAPI route without extra packages", () => {
    const healthcheck = /^HEALTHCHECK\s[\s\S]*?CMD\s+\[(.+)\]\s*$/mu.exec(stage);

    expect(healthcheck).not.toBeNull();
    expect(stage).toMatch(/^HEALTHCHECK\s+--interval=\d+s\s+--timeout=\d+s\s+--start-period=\d+s\s+--retries=\d+/mu);
    expect(healthcheck?.[1]).toContain('"node", "-e"');
    expect(healthcheck?.[1]).toContain("http://127.0.0.1:4000/api/v1/openapi");
    expect(stage).toMatch(/^EXPOSE\s+4000\s*$/mu);
  });

  // createMDX recompiles core/fumadocs/source.config.ts whenever next.config.ts loads unless its
  // own guard is set. That config reaches components and features the runner stage never copies,
  // so without the guard every start logs esbuild errors and an unhandled rejection.
  it("stops fumadocs from recompiling its source config when the image starts", () => {
    const fumadocsNext = createRequire(join(REPO_ROOT, "package.json")).resolve("fumadocs-mdx/next");

    expect(source(fumadocsNext)).toMatch(/process\.env\._FUMADOCS_MDX !== ["']1["']/u);
    expect(stage).toMatch(/^ENV\s+_FUMADOCS_MDX=1\s*$/mu);
  });

  // The workflow set-up loads dotenv, which writes a random line about its own products into every start log.
  it("keeps the messages of dotenv out of the start log", () => {
    const requireFromSetup = createRequire(
      createRequire(join(REPO_ROOT, "package.json")).resolve("@workflow/world-postgres"),
    );

    expect(readFileSync(requireFromSetup.resolve("dotenv"), "utf8")).toContain("DOTENV_CONFIG_QUIET");
    expect(stage).toMatch(/^ENV\s+DOTENV_CONFIG_QUIET=true\s*$/mu);
  });

  // The browser suite and the page crawl start the same production server. Without the guard the content plugin reads
  // a git date for every content file on each start, which kept a CI runner busy for 20 to 40 s and timed out the
  // first test of a shard.
  it("sets the same guard for the production servers the test suites start", () => {
    expect(source("tests/e2e/start-server.ts")).toMatch(/mode === "start" \? \{ _FUMADOCS_MDX: "1" \}/u);
    expect(source(".github/workflows/page-shipping-e2e.yml")).toMatch(/_FUMADOCS_MDX=1 node /u);
  });

  // Next resolves the proxy's rewrite of a missing page against the hostname it was started with. Started on
  // 127.0.0.1 the rewrite became an HTTP call to localhost, which failed now and then with a 500 instead of a 404.
  it("starts the page crawl's server on the hostname the browser suite uses", () => {
    expect(source("tests/e2e/start-server.ts")).toMatch(/"--dns-result-order=ipv4first"/u);
    expect(source(".github/workflows/page-shipping-e2e.yml")).toMatch(
      /node --dns-result-order=ipv4first node_modules\/next\/dist\/bin\/next start \\\n\s+--hostname localhost --port 4499 --keepAliveTimeout 30000/u,
    );
  });
});
